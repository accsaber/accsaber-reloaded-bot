import { Events } from "discord.js";
import { getCategories } from "../api/categories.js";
import type { ArBot } from "../client.js";
import { mainSetting } from "../db.js";
import { WEBHOOK_URL } from "../env.js";
import { CampaignFeed } from "../services/campaign-feed.js";
import { parseCampaignFrame } from "../services/campaign-rules.js";
import { ChatRelay } from "../services/chat-relay.js";
import { ClanFeed, parseClanFrame } from "../services/clan-feed.js";
import { CrateFeed } from "../services/crate-feed.js";
import { parseCrateFrame } from "../services/crate-rules.js";
import { FeedWebSocket } from "../services/feed.js";
import { HubBridge } from "../services/hub-bridge.js";
import { MilestoneFeed } from "../services/milestone-feed.js";
import { MissionFeed } from "../services/mission-feed.js";
import { ScoreFeed } from "../services/score-feed.js";
import { scheduleSupporterReconciliation } from "../services/supporter-reconcile.js";
import { startWebhookReceiver, type WebhookHandlers } from "../services/webhook-receiver.js";
import type {
  MilestoneCompletedPayload,
  MissionCompletedPayload,
  ScoreResponse,
} from "../types/api.js";
import { WEBSITE_URL } from "../utils/embeds.js";
import { publishRoleMessage } from "./reaction-roles.js";

interface RelayedNotification {
  discordId: string;
  notification: { title: string; linkTo: string | null };
}

async function registerCommands(client: ArBot): Promise<void> {
  const [mainOnly, everywhere] = client.commands.partition((command) => command.mainOnly === true);
  await client.application!.commands.set(everywhere.map((command) => command.data.toJSON()));
  const mainGuildId = mainSetting("guildId");
  if (mainGuildId && client.guilds.cache.has(mainGuildId)) {
    await client.application!.commands.set(
      mainOnly.map((command) => command.data.toJSON()),
      mainGuildId
    );
  }
  console.log(`[Commands] Registered ${everywhere.size} global and ${mainOnly.size} main server commands`);
}

function startFeed<T>(
  name: string,
  path: string,
  handle: (message: T) => Promise<void>,
  parse?: (raw: unknown) => T | null
): void {
  const ws = new FeedWebSocket<T>(name, path, parse);
  ws.onMessage((message) => {
    handle(message).catch((err) => console.error(`[${name}] Error handling a message:`, err));
  });
  ws.connect();
}

function startFeeds(client: ArBot): void {
  const score = new ScoreFeed(client);
  const milestone = new MilestoneFeed(client);
  const mission = new MissionFeed(client);
  const crate = new CrateFeed(client);
  const campaign = new CampaignFeed(client);
  const clan = new ClanFeed(client);
  startFeed<ScoreResponse>("ScoreFeed", "/ws/scores", (m) => score.handleScore(m));
  startFeed<MilestoneCompletedPayload>("MilestoneFeed", "/ws/milestones", (m) => milestone.handlePayload(m));
  startFeed<MissionCompletedPayload>("MissionFeed", "/ws/missions", (m) => mission.handlePayload(m));
  startFeed("CrateFeed", "/ws/crates", (m) => crate.handleFrame(m), parseCrateFrame);
  startFeed("CampaignFeed", "/ws/campaigns/progress", (m) => campaign.handleFrame(m), parseCampaignFrame);
  startFeed("ClanFeed", "/ws/clans", (m) => clan.handleFrame(m), parseClanFrame);
}

async function sendNotification(client: ArBot, data: unknown): Promise<void> {
  const { discordId, notification } = data as RelayedNotification;
  const user = await client.users.fetch(discordId);
  await user
    .send({
      content: notification.linkTo
        ? `${notification.title}\n${WEBSITE_URL}${notification.linkTo}`
        : notification.title,
      allowedMentions: { parse: [] },
    })
    .catch(() => undefined);
}

async function startWebhooks(client: ArBot): Promise<void> {
  if (!WEBHOOK_URL) {
    console.log("[Webhooks] WEBHOOK_URL is not set, so the chat relay, the hub bridge and notification DMs are off");
    return;
  }
  const handlers: WebhookHandlers = {
    "notification.discord": (data) => sendNotification(client, data),
  };

  try {
    const relay = new ChatRelay(client);
    await relay.load();
    client.chatRelay = relay;
    handlers["chat.relay.message"] = (data) => relay.onSiteMessage(data);
  } catch (err) {
    console.error("[ChatRelay] Could not start, /relay is off:", err);
  }

  const forumChannelId = mainSetting("hubForumChannelId");
  if (forumChannelId) {
    try {
      const hub = new HubBridge(client, forumChannelId);
      await hub.start();
      client.hubBridge = hub;
      Object.assign(handlers, hub.handlers());
    } catch (err) {
      console.error("[HubBridge] Could not start:", err);
    }
  }

  await startWebhookReceiver(handlers);
}

export default {
  name: Events.ClientReady,
  once: true,
  async execute(client: ArBot) {
    console.log(`Ready as ${client.user?.tag} in ${client.guilds.cache.size} servers`);

    await registerCommands(client).catch((err) => {
      console.error("[Commands] Could not register commands:", err);
    });
    await publishRoleMessage(client).catch((err) => {
      console.error("[ReactionRoles] Failed to publish role message:", err);
    });
    await getCategories().catch((err) => {
      console.error("[Feeds] Failed to pre-warm categories:", err);
    });

    startFeeds(client);
    startWebhooks(client).catch((err) => {
      console.error("[Webhooks] Could not start:", err);
    });

    if (client.granted.seesMembers && mainSetting("guildId")) {
      scheduleSupporterReconciliation(client);
    }
  },
};
