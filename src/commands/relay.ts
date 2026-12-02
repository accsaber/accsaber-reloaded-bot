import {
  ChannelType,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { ApiError, apiGet } from "../api/client.js";
import { findDiscordLink } from "../api/discord-links.js";
import type { ArBot, Command } from "../client.js";
import type { ChatRelay, RelayTarget } from "../services/chat-relay.js";
import type { CampaignResponse } from "../types/api.js";
import { errorEmbed, infoEmbed, linkPromptEmbed, successEmbed } from "../utils/embeds.js";
import { missingPermissions } from "../utils/permissions.js";

type Reply = (title: string, description: string) => Promise<unknown>;

async function resolveTarget(
  interaction: ChatInputCommandInteraction<"cached">,
  sub: string,
  fail: Reply
): Promise<{ target: RelayTarget; name: string } | null> {
  if (sub === "campaign") {
    const slug = interaction.options.getString("campaign", true).split("/").filter(Boolean).pop() ?? "";
    const campaign = await apiGet<CampaignResponse>(`/campaigns/slug/${encodeURIComponent(slug)}`).catch(
      () => null
    );
    if (!campaign) {
      await fail("Campaign Not Found", `No campaign has the slug \`${slug}\`.`);
      return null;
    }
    return { target: { campaignId: campaign.id }, name: campaign.name };
  }

  const link = await findDiscordLink(interaction.user.id);
  if (!link) {
    await interaction.editReply({
      embeds: [linkPromptEmbed("A clan chat relay uses the clan of your own AccSaber account.")],
    });
    return null;
  }
  const clan = link.player.clan;
  if (!clan) {
    await fail("No Clan", "Your AccSaber account is not in a clan.");
    return null;
  }
  return { target: { clanId: clan.id }, name: `[${clan.tag}] ${clan.name}` };
}

async function start(
  interaction: ChatInputCommandInteraction<"cached">,
  relay: ChatRelay,
  sub: string,
  fail: Reply
): Promise<void> {
  const channel = interaction.channel;
  if (channel?.type !== ChannelType.GuildText) {
    await fail("Wrong Channel", "A chat can only be relayed into a normal text channel.");
    return;
  }
  if (relay.has(channel.id)) {
    await fail("Already Relaying", "This channel already relays a chat. Run `/relay stop` first.");
    return;
  }
  const missing = await missingPermissions(channel, ["ViewChannel", "SendMessages", "ManageWebhooks"]);
  if (missing.length > 0) {
    await fail("Arbot Cannot Relay Here", `Arbot is missing these permissions in ${channel}: ${missing.join(", ")}.`);
    return;
  }

  const resolved = await resolveTarget(interaction, sub, fail);
  if (!resolved) return;

  try {
    await relay.create(channel, interaction.user.id, resolved.target);
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
    await fail("Relay Refused", err.message);
    return;
  }

  const oneWay = (interaction.client as ArBot).granted.readsMessages
    ? ""
    : "\n\nMessages typed here do not go back to AccSaber, because Arbot was not granted the Message Content intent.";
  await interaction.editReply({
    embeds: [successEmbed("Relay Started", `${channel} now relays the chat of ${resolved.name}.${oneWay}`)],
  });
}

const relayCommand: Command = {
  data: new SlashCommandBuilder()
    .setName("relay")
    .setDescription("Mirror an AccSaber clan or campaign chat in this channel")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((sub) =>
      sub.setName("clan").setDescription("Relay the chat of your clan here (commander or founder)")
    )
    .addSubcommand((sub) =>
      sub
        .setName("campaign")
        .setDescription("Relay the chat of a campaign you own here")
        .addStringOption((option) =>
          option.setName("campaign").setDescription("The campaign slug or its link").setRequired(true)
        )
    )
    .addSubcommand((sub) => sub.setName("stop").setDescription("Stop the relay in this channel"))
    .addSubcommand((sub) => sub.setName("show").setDescription("Show the relays of this server")),

  async execute(interaction) {
    if (!interaction.inCachedGuild()) return;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const fail: Reply = (title, description) =>
      interaction.editReply({ embeds: [errorEmbed(title, description)] });

    const relay = (interaction.client as ArBot).chatRelay;
    if (!relay) {
      await fail("Relay Unavailable", "Chat relay is not running right now. Try again later.");
      return;
    }

    const sub = interaction.options.getSubcommand(true);
    if (sub === "show") {
      const channels = relay.channelsIn(interaction.guild.channels.cache.keys());
      await interaction.editReply({
        embeds: [
          infoEmbed(
            "Relays In This Server",
            channels.length > 0
              ? channels.map((id) => `<#${id}>`).join("\n")
              : "No channel relays a chat. Run `/relay clan` in the channel you want."
          ),
        ],
      });
      return;
    }

    if (sub === "stop") {
      if (!relay.has(interaction.channelId)) {
        await fail("Nothing To Stop", "This channel does not relay a chat.");
        return;
      }
      await relay.remove(interaction.channelId);
      await interaction.editReply({
        embeds: [successEmbed("Relay Stopped", "This channel no longer relays a chat.")],
      });
      return;
    }

    await start(interaction, relay, sub, fail);
  },
};

export default relayCommand;
