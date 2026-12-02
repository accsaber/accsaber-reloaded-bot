import {
  ChannelType,
  DiscordAPIError,
  RESTJSONErrorCodes,
  type Message,
  type TextChannel,
  type Webhook,
} from "discord.js";
import { TTLMap } from "../api/cache.js";
import { ApiError, apiDelete, apiGet, apiPatch, apiPost } from "../api/client.js";
import type { ArBot } from "../client.js";
import { toDiscord, toSite, type SiteMessage } from "./bridged-message.js";

interface Relay {
  id: string;
  externalId: string;
}

export type RelayTarget = { clanId: string } | { campaignId: string };

const AS_APPLICATION = { asApplication: true };
const EDIT_WINDOW_MS = 86_400_000;

export class ChatRelay {
  private readonly relays = new Map<string, string>();
  private readonly webhooks = new Map<string, Webhook>();
  private readonly siteMessageIds = new TTLMap<string>(EDIT_WINDOW_MS);

  constructor(private readonly client: ArBot) {}

  async load(): Promise<void> {
    const relays = await apiGet<Relay[]>("/chat-relays", AS_APPLICATION);
    for (const relay of relays) this.relays.set(relay.externalId, relay.id);
    console.log(`[ChatRelay] ${relays.length} relays loaded`);
  }

  has(channelId: string): boolean {
    return this.relays.has(channelId);
  }

  channelsIn(channelIds: Iterable<string>): string[] {
    return [...channelIds].filter((id) => this.relays.has(id));
  }

  async create(channel: TextChannel, discordId: string, target: RelayTarget): Promise<void> {
    const relay = await apiPost<Relay>(
      "/chat-relays",
      {
        ...target,
        discordId,
        externalId: channel.id,
        label: `#${channel.name} in ${channel.guild.name}`.slice(0, 100),
      },
      AS_APPLICATION
    );
    this.relays.set(channel.id, relay.id);
  }

  async remove(channelId: string): Promise<void> {
    const relayId = this.relays.get(channelId);
    if (!relayId) return;
    this.relays.delete(channelId);
    this.webhooks.delete(channelId);
    await apiDelete(`/chat-relays/${relayId}`, AS_APPLICATION).catch((err) => {
      if (!(err instanceof ApiError && err.status === 404)) throw err;
    });
  }

  async onSiteMessage(data: unknown): Promise<void> {
    const { externalIds, message } = data as { externalIds: string[]; message: SiteMessage };
    const post = toDiscord(message);
    if (!post) return;
    await Promise.all(
      externalIds.map(async (channelId) => {
        try {
          await (await this.webhookFor(channelId))?.send(post);
        } catch (err) {
          if (err instanceof DiscordAPIError && err.code === RESTJSONErrorCodes.UnknownChannel) {
            await this.remove(channelId);
            return;
          }
          this.webhooks.delete(channelId);
          console.error(`[ChatRelay] Could not post to ${channelId}:`, err);
        }
      })
    );
  }

  async relayToSite(message: Message): Promise<boolean> {
    const relayId = this.relays.get(message.channelId);
    if (!relayId) return false;
    const body = toSite(message);
    if (!body) return true;
    try {
      const sent = await apiPost<{ id: string }>(`/chat-relays/${relayId}/messages`, body, AS_APPLICATION);
      this.siteMessageIds.set(message.id, sent.id);
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 404)) throw err;
      this.relays.delete(message.channelId);
    }
    return true;
  }

  async editOnSite(message: Message): Promise<void> {
    const relayId = this.relays.get(message.channelId);
    const siteMessageId = this.siteMessageIds.get(message.id);
    const body = relayId && siteMessageId && toSite(message);
    if (!body) return;
    await apiPatch(`/chat-relays/${relayId}/messages/${siteMessageId}`, body, AS_APPLICATION).catch((err) => {
      if (!(err instanceof ApiError && err.status === 404)) throw err;
    });
  }

  private async webhookFor(channelId: string): Promise<Webhook | undefined> {
    const known = this.webhooks.get(channelId);
    if (known) return known;
    const channel = await this.client.channels.fetch(channelId);
    if (channel?.type !== ChannelType.GuildText) return undefined;
    const hooks = await channel.fetchWebhooks();
    const webhook =
      hooks.find((hook) => hook.owner?.id === this.client.user?.id) ??
      (await channel.createWebhook({ name: "AccSaber" }));
    this.webhooks.set(channelId, webhook);
    return webhook;
  }
}
