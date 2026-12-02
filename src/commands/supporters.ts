import {
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import type { ArBot } from "../client.js";
import type { Command } from "../client.js";
import { requireMainAdmin } from "../utils/main-admin.js";
import {
  formatReconcileSummary,
  reconcileSupporterRoles,
} from "../services/supporter-reconcile.js";
import { errorEmbed, successEmbed } from "../utils/embeds.js";

const supporters: Command = {
  mainOnly: true,
  data: new SlashCommandBuilder()
    .setName("supporters")
    .setDescription("Supporter management commands.")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((sub) =>
      sub
        .setName("reconcile")
        .setDescription(
          "Walk supporter role holders and revoke stale roles (admin only)."
        )
    ),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!(await requireMainAdmin(interaction))) return;

    const sub = interaction.options.getSubcommand(true);
    if (sub !== "reconcile") {
      await interaction.editReply({
        embeds: [errorEmbed("Unknown Subcommand", `Unknown subcommand: ${sub}`)],
      });
      return;
    }

    const summary = await reconcileSupporterRoles(
      interaction.client as ArBot,
      { dmOnRevoke: true }
    );
    await interaction.editReply({
      embeds: [
        successEmbed("Reconciliation Complete", formatReconcileSummary(summary)),
      ],
    });
  },
};

export default supporters;
