import {
  ChannelType,
  type ForumChannel,
  type Message,
  type Webhook,
} from "discord.js";
import { apiPost } from "../api/client.js";
import type { ArBot } from "../client.js";
import { WEBSITE_URL } from "../utils/embeds.js";
import { toDiscord, toSite, type SiteMessage } from "./bridged-message.js";
import type { WebhookHandlers } from "./webhook-receiver.js";

const DIFFICULTY_ID = /ranked-queue\/([0-9a-f-]{36})/i;

interface MapRef {
  id: string;
  songName: string;
  songAuthor: string;
  mapAuthor: string;
  difficulty: string;
  categoryName: string | null;
  cdnCoverUrl: string | null;
  coverUrl: string | null;
}

interface StatusChange {
  map: MapRef;
  status: string;
  rejected: boolean;
}

export class HubBridge {
  private readonly threads = new Map<string, string>();
  private readonly difficulties = new Map<string, string>();
  private forum!: ForumChannel;
  private webhook!: Webhook;

  constructor(
    private readonly client: ArBot,
    private readonly forumChannelId: string
  ) {}

  async start(): Promise<void> {
    const channel = await this.client.channels.fetch(this.forumChannelId);
    if (channel?.type !== ChannelType.GuildForum) {
      throw new Error(`${this.forumChannelId} is not a forum channel`);
    }
    this.forum = channel;
    const hooks = await channel.fetchWebhooks();
    this.webhook =
      hooks.find((hook) => hook.owner?.id === this.client.user?.id) ??
      (await channel.createWebhook({ name: "AccSaber" }));
    await this.indexThreads();
    console.log(`[HubBridge] ${this.threads.size} threads indexed`);
  }

  handlers(): WebhookHandlers {
    return {
      "map.status.changed": (data) => this.onStatus(data as StatusChange),
      "map.comment.created": (data) => {
        const { map, comment } = data as { map: MapRef; comment: SiteMessage };
        return this.onComment(map, comment);
      },
    };
  }

  async relayToSite(message: Message): Promise<void> {
    const difficultyId = this.difficulties.get(message.channelId);
    const body = difficultyId && toSite(message);
    if (!body) return;
    await apiPost(`/maps/difficulties/${difficultyId}/comments/bridged`, body, { asApplication: true });
  }

  private async indexThreads(): Promise<void> {
    const active = await this.forum.threads.fetchActive();
    const archived = await this.forum.threads.fetchArchived({ fetchAll: true });
    for (const thread of [...active.threads.values(), ...archived.threads.values()]) {
      const starter = await thread.fetchStarterMessage().catch(() => null);
      const id = starter?.content.match(DIFFICULTY_ID)?.[1];
      if (id) this.remember(id, thread.id);
    }
  }

  private remember(difficultyId: string, threadId: string): void {
    this.threads.set(difficultyId, threadId);
    this.difficulties.set(threadId, difficultyId);
  }

  private async onStatus(change: StatusChange): Promise<void> {
    const known = this.threads.has(change.map.id);
    const threadId = await this.threadFor(change.map);
    if (!known && !change.rejected) return;
    const line = change.rejected
      ? "This map was removed from ranking."
      : `This map is now **${change.status.toLowerCase()}**.`;
    await this.webhook.send({ content: line, threadId, allowedMentions: { parse: [] } });
  }

  private async onComment(map: MapRef, comment: SiteMessage): Promise<void> {
    const post = toDiscord(comment);
    if (!post) return;
    await this.webhook.send({ ...post, threadId: await this.threadFor(map) });
  }

  private async threadFor(map: MapRef): Promise<string> {
    const known = this.threads.get(map.id);
    if (known) return known;
    const category = map.categoryName ? ` · ${map.categoryName}` : "";
    const cover = map.cdnCoverUrl ?? map.coverUrl;
    const thread = await this.forum.threads.create({
      name: `${map.songName} (${map.difficulty})`.slice(0, 100),
      message: {
        content: [
          `**${map.songName}** by ${map.songAuthor}, mapped by ${map.mapAuthor}`,
          `${map.difficulty}${category}`,
          `${WEBSITE_URL}/ranked-queue/${map.id}`,
          cover,
        ]
          .filter(Boolean)
          .join("\n"),
        allowedMentions: { parse: [] },
      },
    });
    this.remember(map.id, thread.id);
    return thread.id;
  }
}
