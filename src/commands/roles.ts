import {
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import type { Command } from "../client.js";
import { PLAYER_ROLE, guildRoles, removeRoles, saveRole } from "../db.js";
import { errorEmbed, infoEmbed, successEmbed, warningEmbed } from "../utils/embeds.js";
import { LEVEL_TIERS, roleProblemText, roleProblems, tierLabel } from "../utils/roles.js";

const ROLE_KEYS = [PLAYER_ROLE, ...LEVEL_TIERS.map((tier) => tier.name)];

function keyLabel(key: string): string {
  return key === PLAYER_ROLE ? "Linked player" : tierLabel(key);
}

async function replyWithProblems(
  interaction: ChatInputCommandInteraction<"cached">,
  title: string,
  body: string
): Promise<void> {
  const problems = roleProblems(interaction.guild, guildRoles(interaction.guildId).values());
  await interaction.editReply({
    embeds:
      problems.length > 0
        ? [warningEmbed(title, `${body}\n\n${roleProblemText(problems)}`)]
        : [successEmbed(title, body)],
  });
}

async function create(interaction: ChatInputCommandInteraction<"cached">): Promise<void> {
  const { guild, guildId } = interaction;
  const blocked = roleProblems(guild, []);
  if (blocked.length > 0) {
    await interaction.editReply({ embeds: [errorEmbed("Missing Permission", blocked.join("\n"))] });
    return;
  }

  const mapped = guildRoles(guildId);
  let kept = 0;
  let reused = 0;
  let created = 0;
  for (const tier of LEVEL_TIERS) {
    const current = mapped.get(tier.name);
    if (current && guild.roles.cache.has(current)) {
      kept++;
      continue;
    }
    const label = tierLabel(tier.name);
    const existing = guild.roles.cache.find(
      (role) => !role.managed && role.name.toLowerCase() === label.toLowerCase()
    );
    if (existing) reused++;
    else created++;
    const role =
      existing ??
      (await guild.roles.create({ name: label, color: tier.color, reason: "AccSaber level roles" }));
    saveRole(guildId, tier.name, role.id);
  }

  await replyWithProblems(
    interaction,
    "Level Roles Ready",
    `Created \`${created}\`, matched \`${reused}\` by name and left \`${kept}\` as they were. Members get their role with \`/update\`.`
  );
}

const roles: Command = {
  data: new SlashCommandBuilder()
    .setName("roles")
    .setDescription("Set up AccSaber level roles for this server")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((sub) =>
      sub.setName("create").setDescription("Create the 16 level roles, or reuse the ones that already exist")
    )
    .addSubcommand((sub) =>
      sub
        .setName("set")
        .setDescription("Use one of your own roles for a level tier or for linked players")
        .addStringOption((option) =>
          option
            .setName("for")
            .setDescription("What the role is for")
            .setRequired(true)
            .addChoices(...ROLE_KEYS.map((key) => ({ name: keyLabel(key), value: key })))
        )
        .addRoleOption((option) =>
          option.setName("role").setDescription("The role to give").setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub.setName("off").setDescription("Stop giving out roles in this server")
    )
    .addSubcommand((sub) => sub.setName("show").setDescription("Show the roles of this server")),

  async execute(interaction) {
    if (!interaction.inCachedGuild()) return;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const sub = interaction.options.getSubcommand(true);
    if (sub === "create") return create(interaction);

    if (sub === "set") {
      const key = interaction.options.getString("for", true);
      const role = interaction.options.getRole("role", true);
      saveRole(interaction.guildId, key, role.id);
      return replyWithProblems(interaction, "Role Saved", `${keyLabel(key)} now gives ${role}.`);
    }

    if (sub === "off") {
      removeRoles(interaction.guildId);
      await interaction.editReply({
        embeds: [
          successEmbed(
            "Roles Off",
            "Arbot no longer gives out roles in this server. The Discord roles themselves were not deleted."
          ),
        ],
      });
      return;
    }

    const mapped = guildRoles(interaction.guildId);
    if (mapped.size === 0) {
      await interaction.editReply({
        embeds: [
          infoEmbed(
            "No Roles Set Up",
            "This server does not use AccSaber roles. Run `/roles create` to add the 16 level roles, or `/roles set` to use your own."
          ),
        ],
      });
      return;
    }
    const lines = ROLE_KEYS.filter((key) => mapped.has(key)).map(
      (key) => `${keyLabel(key)}: <@&${mapped.get(key)}>`
    );
    await replyWithProblems(interaction, "Roles In This Server", lines.join("\n"));
  },
};

export default roles;
