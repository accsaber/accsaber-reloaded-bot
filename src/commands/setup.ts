import {
  ChannelType,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { apiGet } from "../api/client.js";
import { findDiscordLink } from "../api/discord-links.js";
import type { Command } from "../client.js";
import {
  FEEDS,
  PRESETS,
  SCOPES,
  guildFeeds,
  removeFeed,
  saveFeed,
  type FeedKey,
  type FeedTarget,
  type Preset,
  type Scope,
} from "../db.js";
import type { PublicClanResponse } from "../types/api.js";
import { errorEmbed, infoEmbed, linkPromptEmbed, successEmbed } from "../utils/embeds.js";
import { missingPermissions } from "../utils/permissions.js";

const FEED_LABEL: Record<FeedKey, string> = {
  score: "Scores",
  milestone: "Milestones",
  mission: "Missions",
  crate: "Crates",
  campaign: "Campaigns",
  clan: "Clans",
};

const PRESET_LABEL: Record<Preset, string> = {
  quiet: "Quiet, only the rare events",
  normal: "Normal",
  everything: "Everything",
};

const SCOPE_LABEL: Record<Scope, string> = {
  members: "Linked members of this server",
  clan: "My clan",
  everyone: "Everyone on AccSaber",
};

const FEED_CHANNELS = [ChannelType.GuildText, ChannelType.GuildAnnouncement] as const;

const choices = <T extends string>(labels: Record<T, string>, keys: readonly T[]) =>
  keys.map((key) => ({ name: labels[key], value: key }));

function defaultScope(feed: FeedKey): Scope {
  return feed === "clan" ? "everyone" : "members";
}

async function describe(target: FeedTarget): Promise<string> {
  let scope = SCOPE_LABEL[target.scope].toLowerCase();
  if (target.scope === "clan") {
    const clan = await apiGet<{ clan: PublicClanResponse }>(`/clans/${target.clanId}`).then(
      (found) => found.clan,
      () => null
    );
    scope = clan ? `[${clan.tag}] ${clan.name}` : "one clan";
  }
  return `**${FEED_LABEL[target.feed]}** in <#${target.channelId}>, ${target.preset}, ${scope}`;
}

async function setFeed(interaction: ChatInputCommandInteraction<"cached">): Promise<void> {
  const feed = interaction.options.getString("feed", true) as FeedKey;
  const channel = interaction.options.getChannel("channel", true, FEED_CHANNELS);
  const current = guildFeeds(interaction.guildId).find(
    (target) => target.feed === feed && target.channelId === channel.id
  );
  const scopeOption = interaction.options.getString("scope") as Scope | null;
  const preset = (interaction.options.getString("preset") ?? current?.preset ?? "normal") as Preset;
  const scope = scopeOption ?? current?.scope ?? defaultScope(feed);

  if (preset === "everything" && scope === "everyone") {
    await interaction.editReply({
      embeds: [
        errorEmbed(
          "Too Much For One Channel",
          "Everything for everyone on AccSaber would post every single event on the site. Pick linked members or your clan as the scope, or use the normal preset."
        ),
      ],
    });
    return;
  }
  if (feed === "clan" && scope === "members") {
    await interaction.editReply({
      embeds: [
        errorEmbed(
          "Not Available For Clans",
          "A clan event does not belong to one player. Use the scope My clan or Everyone on AccSaber for this feed."
        ),
      ],
    });
    return;
  }

  let clanId = scope === "clan" && !scopeOption ? (current?.clanId ?? null) : null;
  if (scope === "clan" && !clanId) {
    const link = await findDiscordLink(interaction.user.id);
    if (!link) {
      await interaction.editReply({
        embeds: [linkPromptEmbed("The clan scope uses the clan of your own AccSaber account.")],
      });
      return;
    }
    clanId = link.player.clan?.id ?? null;
    if (!clanId) {
      await interaction.editReply({
        embeds: [errorEmbed("No Clan", "Your AccSaber account is not in a clan.")],
      });
      return;
    }
  }

  const missing = await missingPermissions(channel, ["ViewChannel", "SendMessages", "AttachFiles"]);
  if (missing.length > 0) {
    await interaction.editReply({
      embeds: [
        errorEmbed(
          "Arbot Cannot Post There",
          `Arbot is missing these permissions in ${channel}: ${missing.join(", ")}.`
        ),
      ],
    });
    return;
  }

  const target = { guildId: interaction.guildId, feed, channelId: channel.id, preset, scope, clanId };
  saveFeed(target);
  await interaction.editReply({ embeds: [successEmbed("Feed Saved", await describe(target))] });
}

async function show(interaction: ChatInputCommandInteraction<"cached">): Promise<void> {
  const targets = guildFeeds(interaction.guildId);
  const lines = await Promise.all(targets.map(describe));
  const off = FEEDS.filter((feed) => !targets.some((target) => target.feed === feed));
  if (off.length > 0) lines.push(`Off: ${off.map((feed) => FEED_LABEL[feed]).join(", ")}`);
  if (targets.length === 0) {
    lines.push(
      "",
      "Run `/setup feed` to send a feed to a channel.",
      "Run `/roles create` if you want level roles.",
      "Run `/relay clan` in a channel to mirror your clan chat."
    );
  }
  await interaction.editReply({
    embeds: [infoEmbed("Feeds In This Server", lines.join("\n"))],
  });
}

const setup: Command = {
  data: new SlashCommandBuilder()
    .setName("setup")
    .setDescription("Choose which AccSaber feeds this server gets")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((sub) =>
      sub
        .setName("feed")
        .setDescription("Send a feed to a channel, or change it in a channel that already has it")
        .addStringOption((option) =>
          option
            .setName("feed")
            .setDescription("Which feed")
            .setRequired(true)
            .addChoices(...choices(FEED_LABEL, FEEDS))
        )
        .addChannelOption((option) =>
          option
            .setName("channel")
            .setDescription("Where it posts")
            .setRequired(true)
            .addChannelTypes(...FEED_CHANNELS)
        )
        .addStringOption((option) =>
          option
            .setName("preset")
            .setDescription("How much it posts (default: Normal)")
            .addChoices(...choices(PRESET_LABEL, PRESETS))
        )
        .addStringOption((option) =>
          option
            .setName("scope")
            .setDescription("Whose events it posts (default: linked members of this server)")
            .addChoices(...choices(SCOPE_LABEL, SCOPES))
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("off")
        .setDescription("Turn a feed off")
        .addStringOption((option) =>
          option
            .setName("feed")
            .setDescription("Which feed")
            .setRequired(true)
            .addChoices(...choices(FEED_LABEL, FEEDS))
        )
        .addChannelOption((option) =>
          option
            .setName("channel")
            .setDescription("Only turn it off in this channel (default: every channel)")
            .addChannelTypes(...FEED_CHANNELS)
        )
    )
    .addSubcommand((sub) => sub.setName("show").setDescription("Show the feeds of this server")),

  async execute(interaction) {
    if (!interaction.inCachedGuild()) return;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const sub = interaction.options.getSubcommand(true);
    if (sub === "feed") return setFeed(interaction);
    if (sub === "show") return show(interaction);

    const feed = interaction.options.getString("feed", true) as FeedKey;
    const channel = interaction.options.getChannel("channel");
    const removed = removeFeed(interaction.guildId, feed, channel?.id ?? null);
    const where = channel ? `in ${channel}` : "for this server";
    await interaction.editReply({
      embeds: [
        successEmbed(
          "Feed Off",
          removed > 0 ? `${FEED_LABEL[feed]} is off ${where}.` : `${FEED_LABEL[feed]} was already off ${where}.`
        ),
      ],
    });
  },
};

export default setup;
