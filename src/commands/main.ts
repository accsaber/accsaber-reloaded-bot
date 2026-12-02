import {
  ChannelType,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import type { ArBot, Command } from "../client.js";
import { mainSetting, saveMainSetting, type ReactionRoles } from "../db.js";
import { publishRoleMessage } from "../events/reaction-roles.js";
import { successEmbed } from "../utils/embeds.js";
import { requireMainAdmin } from "../utils/main-admin.js";

const SUPPORTER_TIERS = ["Bronze", "Silver", "Gold"];

function reactionRoles(): ReactionRoles {
  return mainSetting("reactionRoles") ?? { channelId: "", roles: [] };
}

const main: Command = {
  mainOnly: true,
  data: new SlashCommandBuilder()
    .setName("main")
    .setDescription("Settings that only exist in the AccSaber server")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((sub) =>
      sub
        .setName("supporter-role")
        .setDescription("Set the role of a supporter tier")
        .addStringOption((option) =>
          option
            .setName("tier")
            .setDescription("The supporter tier")
            .setRequired(true)
            .addChoices(...SUPPORTER_TIERS.map((tier) => ({ name: tier, value: tier })))
        )
        .addRoleOption((option) => option.setName("role").setDescription("Its role").setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName("admin-role")
        .setDescription("Add or remove a role that can use the supporter commands")
        .addRoleOption((option) => option.setName("role").setDescription("The role").setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName("reaction-channel")
        .setDescription("Move the reaction role message to another channel")
        .addChannelOption((option) =>
          option
            .setName("channel")
            .setDescription("The channel")
            .setRequired(true)
            .addChannelTypes(ChannelType.GuildText)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("reaction-role")
        .setDescription("Add or change a reaction role")
        .addStringOption((option) => option.setName("emoji").setDescription("The emoji").setRequired(true))
        .addStringOption((option) => option.setName("label").setDescription("The text next to it").setRequired(true))
        .addRoleOption((option) => option.setName("role").setDescription("The role it gives").setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName("reaction-role-remove")
        .setDescription("Remove a reaction role")
        .addStringOption((option) => option.setName("emoji").setDescription("The emoji").setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName("hub")
        .setDescription("Set the forum the ranking hub is mirrored into, or leave it empty to turn it off")
        .addChannelOption((option) =>
          option.setName("forum").setDescription("The forum channel").addChannelTypes(ChannelType.GuildForum)
        )
    ),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (!(await requireMainAdmin(interaction))) return;

    const client = interaction.client as ArBot;
    const { options } = interaction;
    const done = (text: string) =>
      interaction.editReply({ embeds: [successEmbed("Saved", text)] });

    switch (options.getSubcommand(true)) {
      case "supporter-role": {
        const tier = options.getString("tier", true);
        const role = options.getRole("role", true);
        const kept = Object.entries(mainSetting("supporterRoles") ?? {}).filter(([, name]) => name !== tier);
        saveMainSetting("supporterRoles", Object.fromEntries([...kept, [role.id, tier]]));
        await done(`${tier} supporters are ${role}.`);
        return;
      }
      case "admin-role": {
        const role = options.getRole("role", true);
        const current = mainSetting("adminRoleIds") ?? [];
        const removing = current.includes(role.id);
        saveMainSetting(
          "adminRoleIds",
          removing ? current.filter((id) => id !== role.id) : [...current, role.id]
        );
        await done(removing ? `${role} can no longer use the supporter commands.` : `${role} can use the supporter commands.`);
        return;
      }
      case "reaction-channel": {
        saveMainSetting("reactionRoles", {
          ...reactionRoles(),
          channelId: options.getChannel("channel", true).id,
        });
        await publishRoleMessage(client);
        await done("The reaction role message was posted in the new channel.");
        return;
      }
      case "reaction-role": {
        const emoji = options.getString("emoji", true).trim();
        const role = options.getRole("role", true);
        const current = reactionRoles();
        saveMainSetting("reactionRoles", {
          ...current,
          roles: [
            ...current.roles.filter((entry) => entry.emoji !== emoji),
            { emoji, roleId: role.id, label: options.getString("label", true) },
          ],
        });
        await publishRoleMessage(client);
        await done(`${emoji} gives ${role}.`);
        return;
      }
      case "reaction-role-remove": {
        const emoji = options.getString("emoji", true).trim();
        const current = reactionRoles();
        saveMainSetting("reactionRoles", {
          ...current,
          roles: current.roles.filter((entry) => entry.emoji !== emoji),
        });
        await publishRoleMessage(client);
        await done(`${emoji} was removed from the list. Arbot's old reaction stays on the message until you remove it.`);
        return;
      }
      case "hub": {
        const forum = options.getChannel("forum");
        saveMainSetting("hubForumChannelId", forum?.id ?? "");
        await done(
          forum
            ? `The ranking hub will be mirrored into ${forum} after the next restart.`
            : "The ranking hub bridge will be off after the next restart."
        );
      }
    }
  },
};

export default main;
