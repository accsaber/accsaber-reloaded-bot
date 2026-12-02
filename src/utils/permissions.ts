import { PermissionFlagsBits, type GuildBasedChannel } from "discord.js";

const NAMES = {
  ViewChannel: "View Channel",
  SendMessages: "Send Messages",
  AttachFiles: "Attach Files",
  ManageWebhooks: "Manage Webhooks",
} as const;

export type NeededPermission = keyof typeof NAMES;

export async function missingPermissions(
  channel: GuildBasedChannel,
  needed: readonly NeededPermission[]
): Promise<string[]> {
  const me = channel.guild.members.me ?? (await channel.guild.members.fetchMe());
  const permissions = channel.permissionsFor(me);
  return needed.filter((name) => !permissions.has(PermissionFlagsBits[name])).map((name) => NAMES[name]);
}
