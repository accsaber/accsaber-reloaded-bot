import {
  ChannelType,
  type ForumChannel,
  type Message,
  type Webhook,
} from "discord.js";
import { apiPost } from "../api/client.js";
import type { ArBot } from "../client.js";
import { formatDifficulty } from "../utils/canvas-utils.js";
import { WEBSITE_URL } from "../utils/embeds.js";
import { toDiscord, toSite, type SiteMessage } from "./bridged-message.js";
import type { WebhookHandlers } from "./webhook-receiver.js";

const DIFFICULTY_ID = /ranked-queue\/([0-9a-f-]{36})/i;
const QUEUE_TAG = "Added to Queue";
const REJECTED_TAG = "Rejected";
const QUEUED_STATUSES = ["queue", "qualified", "ranked"];

interface MapRef {
  id: string;
  songName: string;
  songAuthor: string;
  difficulty: string;
  categoryName: string | null;
}

interface StatusChange {
  map: MapRef;
  status: string;
  rejected: boolean;
  reason: string | null;
}

interface VoteCast {
  map: MapRef;
  vote: string;
  reason: string | null;
  updated: boolean;
  rating: number;
}

function titled(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

function quoted(label: string, reason: string | null | undefined): string {
  return reason?.trim() ? `${label} "${reason.trim()}"` : "";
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
      "map.vote.cast": (data) => this.onVote(data as VoteCast),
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
    const threadId = this.threads.get(change.map.id);
    if (!threadId) return;
    const thread = await this.forum.threads.fetch(threadId);
    if (!thread) return;
    if (thread.archived) await thread.setArchived(false);
    const status = change.status.toLowerCase();
    await thread.edit({
      locked: false,
      appliedTags: this.tagIds(
        change.map.categoryName,
        change.rejected ? REJECTED_TAG : QUEUED_STATUSES.includes(status) && QUEUE_TAG
      ),
    });
    const label = !change.rejected
      ? titled(status)
      : status === "suggested" || status === "queue"
        ? "Rejected"
        : "Removed from ranking";
    const reason = change.rejected ? quoted(" Reason:", change.reason) : "";
    await this.say(threadId, `Status of map changed to **${label}**.${reason}`);
    if (!change.rejected) return;
    await thread.edit({ locked: true, archived: true });
  }

  private async onVote(cast: VoteCast): Promise<void> {
    const threadId = this.threads.get(cast.map.id);
    if (!threadId) return;
    const vote = `**${titled(cast.vote)}**`;
    const lead = cast.updated ? `Anonymous vote changed to ${vote}` : `Anonymous ${vote}`;
    const rating = `${cast.rating > 0 ? "+" : ""}${cast.rating}`;
    await this.say(threadId, `${lead}${quoted(":", cast.reason)} Current Rating: **${rating}**`);
  }

  private async say(threadId: string, content: string): Promise<void> {
    await this.webhook.send({ content: content.slice(0, 2000), threadId, allowedMentions: { parse: [] } });
  }

  private tagIds(...names: (string | null | false)[]): string[] {
    const wanted = names.filter((name) => typeof name === "string").map((name) => name.toLowerCase());
    return this.forum.availableTags
      .filter((tag) => wanted.includes(tag.name.toLowerCase()))
      .map((tag) => tag.id);
  }

  private async onComment(map: MapRef, comment: SiteMessage): Promise<void> {
    const post = toDiscord(comment);
    if (!post) return;
    await this.webhook.send({ ...post, threadId: await this.threadFor(map) });
  }

  private async threadFor(map: MapRef): Promise<string> {
    const known = this.threads.get(map.id);
    if (known) return known;
    const thread = await this.forum.threads.create({
      name: `${map.songAuthor} - ${map.songName} (${formatDifficulty(map.difficulty)})`.slice(0, 100),
      appliedTags: this.tagIds(map.categoryName),
      message: {
        content: `${WEBSITE_URL}/ranked-queue/${map.id}\nArbot made this thread automatically when the map got its first comment on AccSaber.`,
        allowedMentions: { parse: [] },
      },
    });
    this.remember(map.id, thread.id);
    return thread.id;
  }
}
