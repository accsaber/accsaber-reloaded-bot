import type { ChatInputCommandInteraction } from "discord.js";
import { mainSetting } from "../db.js";
import { errorEmbed } from "./embeds.js";

export async function requireMainAdmin(interaction: ChatInputCommandInteraction): Promise<boolean> {
  const adminRoleIds = mainSetting("adminRoleIds") ?? [];
  if (adminRoleIds.length === 0) return true;

  const member = interaction.member;
  const memberRoles =
    member && "roles" in member
      ? typeof member.roles === "object" && "cache" in member.roles
        ? Array.from(member.roles.cache.keys())
        : Array.isArray(member.roles)
          ? member.roles
          : []
      : [];
  if (adminRoleIds.some((r) => memberRoles.includes(r))) return true;

  await interaction.editReply({
    embeds: [errorEmbed("Not Allowed", "You do not have permission to use this command.")],
  });
  return false;
}
