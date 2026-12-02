import { DiscordAPIError, Events, MessageFlags } from "discord.js";
import type { ArBot } from "../client.js";
import type { Interaction } from "discord.js";
import { errorEmbed } from "../utils/embeds.js";

export default {
  name: Events.InteractionCreate,
  async execute(interaction: Interaction) {
    if (!interaction.isChatInputCommand()) return;

    const client = interaction.client as ArBot;
    const command = client.commands.get(interaction.commandName);

    if (!command) return;

    try {
      await command.execute(interaction);
    } catch (err) {
      console.error(`Error executing /${interaction.commandName}:`, err);

      const embed = errorEmbed(
        "Something went wrong",
        "An unexpected error occurred. Try again later."
      );

      try {
        if (interaction.deferred || interaction.replied) {
          await interaction.editReply({ embeds: [embed] });
        } else {
          await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
        }
      } catch (replyErr) {
        if (replyErr instanceof DiscordAPIError && (replyErr.code === 10062 || replyErr.code === 40060)) {
          return;
        }
        console.error("Failed to send error reply:", replyErr);
      }
    }
  },
};
