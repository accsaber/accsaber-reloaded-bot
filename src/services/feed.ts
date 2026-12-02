import {
  DiscordAPIError,
  RESTJSONErrorCodes,
  type Client,
  type MessageCreateOptions,
} from "discord.js";
import WebSocket from "ws";
import { feedTargets, removeFeed, type FeedKey, type FeedTarget, type Preset } from "../db.js";
import type { PlayerRef } from "../types/api.js";
import { API_BASE_URL } from "../env.js";
import { MAX_EVENT_AGE_SECONDS } from "../presets.js";
import { discordIdOf, isMember, playerClanId } from "./audience.js";

const FAST_RETRY_LIMIT = 3;
const FAST_RETRY_INTERVAL = 5_000;
const SLOW_RETRY_INTERVAL = 60_000;
const PING_INTERVAL = 30_000;
const PONG_TIMEOUT = 10_000;
const DEDUPE_TTL_MS = 24 * 60 * 60 * 1000;

export type FeedMessage = Pick<MessageCreateOptions, "content" | "files" | "components">;

interface FeedEvent {
  feed: FeedKey;
  presets: readonly Preset[];
  playerId?: string;
  clanIds?: (string | null | undefined)[];
  everyClan?: boolean;
  build: () => Promise<FeedMessage>;
}

export function clanIdsOf(player: PlayerRef): (string | null)[] | undefined {
  return player.clan === undefined ? undefined : [player.clan?.id ?? null];
}

export function isStale(isoDate: string): boolean {
  const at = Date.parse(isoDate);
  return Number.isFinite(at) && (Date.now() - at) / 1000 > MAX_EVENT_AGE_SECONDS;
}

export class Dedupe {
  private readonly seen = new Map<string, number>();

  first(key: string): boolean {
    const now = Date.now();
    for (const [seenKey, expiresAt] of this.seen) {
      if (expiresAt < now) this.seen.delete(seenKey);
    }
    if (this.seen.has(key)) return false;
    this.seen.set(key, now + DEDUPE_TTL_MS);
    return true;
  }
}

interface Audience {
  everyClan: boolean;
  clanIds: () => Promise<(string | null | undefined)[]>;
  discordId: () => Promise<string | null>;
}

function once<T>(load: () => Promise<T>): () => Promise<T> {
  let loaded: Promise<T> | undefined;
  return () => (loaded ??= load());
}

function audienceOf(event: FeedEvent): Audience {
  const { playerId } = event;
  return {
    everyClan: event.everyClan === true,
    clanIds: once(async () => event.clanIds ?? (playerId ? [await playerClanId(playerId)] : [])),
    discordId: once(async () => (playerId ? discordIdOf(playerId) : null)),
  };
}

async function inScope(client: Client, target: FeedTarget, audience: Audience): Promise<boolean> {
  if (target.scope === "everyone") return true;
  if (target.scope === "clan") {
    return audience.everyClan || (await audience.clanIds()).includes(target.clanId);
  }
  const discordId = await audience.discordId();
  return discordId !== null && isMember(client, target.guildId, discordId);
}

async function send(client: Client, target: FeedTarget, message: FeedMessage): Promise<void> {
  try {
    const channel = await client.channels.fetch(target.channelId);
    if (!channel?.isSendable()) return;
    await channel.send({ ...message, allowedMentions: { parse: [] } });
  } catch (err) {
    if (err instanceof DiscordAPIError && err.code === RESTJSONErrorCodes.UnknownChannel) {
      removeFeed(target.guildId, target.feed);
      console.log(`[Feed] Channel ${target.channelId} is gone, turned off ${target.feed} for ${target.guildId}`);
      return;
    }
    console.error(`[Feed] Could not send ${target.feed} to ${target.channelId}:`, err);
  }
}

export async function dispatch(client: Client, event: FeedEvent): Promise<void> {
  const candidates = feedTargets(event.feed).filter((target) => event.presets.includes(target.preset));
  if (candidates.length === 0) return;

  const audience = audienceOf(event);
  const matches = await Promise.all(
    candidates.map((target) =>
      inScope(client, target, audience).catch((err) => {
        console.error(`[Feed] Scope check failed for ${target.guildId}:`, err);
        return false;
      })
    )
  );
  const targets = candidates.filter((_, i) => matches[i]);
  if (targets.length === 0) return;

  const message = await event.build();
  await Promise.all(targets.map((target) => send(client, target, message)));
}

function deriveWsUrl(path: string): string {
  const base = API_BASE_URL.replace(/\/v1\/?$/, "");
  const wsBase = base.replace(/^https:/, "wss:").replace(/^http:/, "ws:");
  return `${wsBase}${path}`;
}

export class FeedWebSocket<T> {
  private ws: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pongTimer: ReturnType<typeof setTimeout> | null = null;
  private handlers: ((message: T) => void)[] = [];
  private destroyed = false;
  private failedAttempts = 0;
  private readonly name: string;
  private readonly url: string;
  private readonly parse: (raw: unknown) => T | null;

  constructor(
    name: string,
    path: string,
    parse: (raw: unknown) => T | null = (raw) => raw as T
  ) {
    this.name = name;
    this.url = deriveWsUrl(path);
    this.parse = parse;
  }

  onMessage(handler: (message: T) => void): void {
    this.handlers.push(handler);
  }

  connect(): void {
    if (this.destroyed) return;

    console.log(`[${this.name}] Connecting to ${this.url}`);

    try {
      this.ws = new WebSocket(this.url);
    } catch (err) {
      console.error(`[${this.name}] Failed to construct WebSocket:`, err);
      this.scheduleReconnect();
      return;
    }

    this.ws.on("open", () => {
      this.failedAttempts = 0;
      console.log(`[${this.name}] WebSocket connected`);
      this.startHeartbeat();
    });

    this.ws.on("message", (data) => {
      this.handleMessage(data.toString());
    });

    this.ws.on("pong", () => {
      this.clearPongTimer();
    });

    this.ws.on("close", (code, reason) => {
      console.log(
        `[${this.name}] WebSocket closed (code=${code}, reason=${reason.toString()})`
      );
      this.stopHeartbeat();
      this.ws = null;
      this.scheduleReconnect();
    });

    this.ws.on("error", (err) => {
      console.error(`[${this.name}] WebSocket error:`, err);
    });
  }

  destroy(): void {
    this.destroyed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.stopHeartbeat();
    if (this.ws) {
      this.ws.removeAllListeners();
      this.ws.close();
    }
    this.ws = null;
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.pingTimer = setInterval(() => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      try {
        this.ws.ping();
      } catch (err) {
        console.error(`[${this.name}] Failed to send ping:`, err);
        return;
      }
      this.pongTimer = setTimeout(() => {
        console.warn(`[${this.name}] Pong timeout, terminating connection`);
        this.ws?.terminate();
      }, PONG_TIMEOUT);
    }, PING_INTERVAL);
  }

  private stopHeartbeat(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.clearPongTimer();
  }

  private clearPongTimer(): void {
    if (this.pongTimer) {
      clearTimeout(this.pongTimer);
      this.pongTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.destroyed) return;
    if (this.reconnectTimer) return;

    this.failedAttempts++;
    const isFastRetry = this.failedAttempts <= FAST_RETRY_LIMIT;
    const delay = isFastRetry ? FAST_RETRY_INTERVAL : SLOW_RETRY_INTERVAL;

    console.log(
      `[${this.name}] Reconnecting in ${delay}ms (attempt ${this.failedAttempts}, ${isFastRetry ? "fast" : "slow"})`
    );
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private handleMessage(data: string): void {
    let raw: unknown;
    try {
      raw = JSON.parse(data);
    } catch (err) {
      console.error(`[${this.name}] Failed to parse message:`, err);
      return;
    }

    const message = this.parse(raw);
    if (message === null) return;

    for (const handler of this.handlers) {
      try {
        handler(message);
      } catch (err) {
        console.error(`[${this.name}] Handler error:`, err);
      }
    }
  }
}
