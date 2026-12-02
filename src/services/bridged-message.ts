import type { Message, WebhookMessageCreateOptions } from "discord.js";
import type { PlayerRef } from "../types/api.js";

const MAX_FILES = 10;

interface Attachment {
  url: string;
  name: string | null;
  width: number | null;
  height: number | null;
}

export interface SiteMessage {
  author: PlayerRef | null;
  content: string | null;
  senderName: string | null;
  senderAvatarUrl: string | null;
  attachments?: Attachment[] | null;
}

interface BridgedMessage {
  discordId: string;
  senderName: string;
  senderAvatarUrl: string;
  content: string;
  attachments: Attachment[];
}

export function toSite(message: Message): BridgedMessage | null {
  const attachments = [...message.attachments.values()].slice(0, MAX_FILES).map((file) => ({
    url: file.url,
    name: file.name.slice(0, 255),
    width: file.width || null,
    height: file.height || null,
  }));
  const content = message.cleanContent.slice(0, 2000);
  if (!content.trim() && attachments.length === 0) return null;
  return {
    discordId: message.author.id,
    senderName: (message.member?.displayName ?? message.author.displayName).slice(0, 32),
    senderAvatarUrl: message.author.displayAvatarURL({ extension: "png", size: 128 }),
    content,
    attachments,
  };
}

export function toDiscord(message: SiteMessage): WebhookMessageCreateOptions | null {
  const content = [message.content, ...(message.attachments ?? []).map((file) => file.url)]
    .filter(Boolean)
    .join("\n");
  if (!content) return null;
  return {
    content: content.slice(0, 2000),
    username: (message.senderName ?? message.author?.name ?? "AccSaber").slice(0, 80),
    avatarURL:
      message.senderAvatarUrl ?? message.author?.cdnAvatarUrl ?? message.author?.avatarUrl ?? undefined,
    allowedMentions: { parse: [] },
  };
}
