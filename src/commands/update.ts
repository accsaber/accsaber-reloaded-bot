import { EmbedBuilder, InteractionContextType, SlashCommandBuilder } from "discord.js";
import type { Command } from "../client.js";
import { findDiscordLink } from "../api/discord-links.js";
import { getUserLevel } from "../api/users.js";
import { PLAYER_ROLE, guildRoles } from "../db.js";
import { errorEmbed, linkPromptEmbed } from "../utils/embeds.js";
import { roleProblemText, roleProblems, syncLevelRoles, tierLabel } from "../utils/roles.js";

const update: Command = {
  data: new SlashCommandBuilder()
    .setName("update")
    .setDescription("Update your level roles based on your current AccSaber level")
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    if (!interaction.inCachedGuild()) return;
    await interaction.deferReply();

    const roles = guildRoles(interaction.guildId);
    if (roles.size === 0) {
      await interaction.editReply({
        embeds: [
          errorEmbed(
            "No Roles Here",
            "This server does not use AccSaber level roles. Someone with Manage Server can add them with `/roles create`."
          ),
        ],
      });
      return;
    }

    const problems = roleProblems(interaction.guild, roles.values());
    if (problems.length > 0) {
      await interaction.editReply({
        embeds: [errorEmbed("Arbot Cannot Give These Roles", roleProblemText(problems))],
      });
      return;
    }

    const link = await findDiscordLink(interaction.user.id);
    if (!link) {
      await interaction.editReply({
        embeds: [
          linkPromptEmbed(
            "You need to link your Discord account before your roles can be updated."
          ),
        ],
      });
      return;
    }

    const levelData = await getUserLevel(link.player.id);
    const member = await interaction.guild.members.fetch(interaction.user.id);

    const playerRole = roles.get(PLAYER_ROLE);
    if (playerRole && !member.roles.cache.has(playerRole)) {
      await member.roles.add(playerRole);
    }

    const result = await syncLevelRoles(member, levelData.level, roles);

    if (!result) {
      await interaction.editReply({
        embeds: [errorEmbed("Error", "Could not determine your level tier.")],
      });
      return;
    }

    const label = tierLabel(result.tier.name);
    const roleChanged = result.added || result.removed.length > 0;

    const embed = new EmbedBuilder()
      .setColor(result.tier.color)
      .addFields(
        { name: "Level", value: `\`${levelData.level}\``, inline: true },
        { name: "Tier", value: label, inline: true }
      );

    if (roleChanged) {
      embed
        .setTitle("Congratulations!")
        .setDescription(`${interaction.user} advanced to **${label}**!`);
    } else {
      embed
        .setTitle("Level Roles Updated")
        .setDescription("No role changes needed.");
    }

    await interaction.editReply({ embeds: [embed] });
  },
};

export default update;
