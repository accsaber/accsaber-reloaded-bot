import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  type Client,
} from "discord.js";
import { getCategoryById } from "../api/categories.js";
import { getCompletionStatsById, getMilestoneHolders } from "../api/milestones.js";
import { getUserLevel } from "../api/users.js";
import type { Preset } from "../db.js";
import { EVERYTHING, MILESTONE_RULES, NORMAL_UP, QUIET_UP } from "../presets.js";
import type {
  MilestoneCompletedPayload,
  MilestonePayloadEntry,
  MilestoneSetPayloadEntry,
} from "../types/api.js";
import {
  renderMilestoneCard,
  renderMilestoneSetCard,
  type MilestoneCardData,
  type MilestoneSetCardData,
  TIER_LABEL,
} from "../utils/milestone-card-renderer.js";
import { feedSearchLine, renderTemplate } from "../utils/templates.js";
import { Dedupe, clanIdsOf, dispatch, isStale, type FeedMessage } from "./feed.js";

const MAX_MILESTONES_PER_PAYLOAD = 5;
const MAX_PAYLOADS_PER_MINUTE = 15;
const BURST_WINDOW_MS = 60_000;

interface TriggerResult {
  title: string;
  subtitle?: string;
  color: string;
  presets: readonly Preset[];
}

function profileRow(profileUrl: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setLabel("Profile").setStyle(ButtonStyle.Link).setURL(profileUrl)
  );
}

async function milestoneMessage(card: MilestoneCardData): Promise<FeedMessage> {
  const result = await renderMilestoneCard(card);
  return {
    content: feedSearchLine(
      [card.user.name],
      [card.milestone.title, TIER_LABEL[card.milestone.tier]],
      [card.category?.name]
    ),
    files: [new AttachmentBuilder(result.image, { name: "milestone-feed.png" })],
    components: [profileRow(result.profileUrl)],
  };
}

async function setMessage(card: MilestoneSetCardData): Promise<FeedMessage> {
  const result = await renderMilestoneSetCard(card);
  return {
    content: feedSearchLine([card.user.name], [card.set.title, "Set Complete"]),
    files: [new AttachmentBuilder(result.image, { name: "milestone-set-feed.png" })],
    components: [profileRow(result.profileUrl)],
  };
}

function templateVars(
  payload: MilestoneCompletedPayload,
  milestone: MilestonePayloadEntry
): Record<string, string> {
  return {
    milestoneType: milestone.type,
    tier: milestone.tier,
    playerName: payload.player.name,
  };
}

function userRef(payload: MilestoneCompletedPayload): MilestoneCardData["user"] {
  return {
    id: payload.player.id,
    name: payload.player.name,
    country: payload.player.country ?? null,
    avatarUrl: payload.player.cdnAvatarUrl ?? payload.player.avatarUrl ?? null,
  };
}

export class MilestoneFeed {
  private readonly cfg = MILESTONE_RULES;
  private readonly dedupe = new Dedupe();
  private readonly arrivals: number[] = [];
  private burstActive = false;

  constructor(private readonly client: Client) {}

  async handlePayload(payload: MilestoneCompletedPayload): Promise<void> {
    const milestones = payload.milestones ?? [];
    const sets = payload.sets ?? [];
    if (milestones.length === 0 && sets.length === 0) return;

    if (milestones.length > MAX_MILESTONES_PER_PAYLOAD) {
      console.log(
        `[MilestoneFeed] Dropping backfill-shaped payload (milestones=${milestones.length}) for user ${payload.player.name}`
      );
      return;
    }

    if (this.isBurst()) return;
    if (isStale(payload.completedAt)) return;

    const { player } = payload;
    const audience = { feed: "milestone" as const, playerId: player.id, clanIds: clanIdsOf(player) };

    for (const milestone of milestones) {
      const trigger = await this.trigger(payload, milestone);
      if (!this.dedupe.first(`${player.id}:${milestone.id}`)) continue;
      await dispatch(this.client, {
        ...audience,
        presets: trigger.presets,
        build: async () => milestoneMessage(await this.buildCard(payload, milestone, trigger)),
      });
    }

    for (const set of sets) {
      if (!this.dedupe.first(`${player.id}:set:${set.id}`)) continue;
      await dispatch(this.client, {
        ...audience,
        presets: QUIET_UP,
        build: async () => setMessage(await this.buildSetCard(payload, set)),
      });
    }
  }

  private async trigger(
    payload: MilestoneCompletedPayload,
    milestone: MilestonePayloadEntry
  ): Promise<TriggerResult> {
    const failed = (err: unknown) => {
      console.error("[MilestoneFeed] Trigger check failed:", err);
      return null;
    };
    return (
      (await this.checkFirstCompletion(payload, milestone).catch(failed)) ??
      (await this.checkRare(payload, milestone).catch(failed)) ??
      this.tierTrigger(payload, milestone)
    );
  }

  private async checkFirstCompletion(
    payload: MilestoneCompletedPayload,
    milestone: MilestonePayloadEntry
  ): Promise<TriggerResult | null> {
    const { firstCompletion } = this.cfg;

    const holders = await getMilestoneHolders(milestone.id, {
      page: 0,
      size: 1,
      sort: "completedAt,asc",
    });
    if (
      holders.totalElements !== 1 ||
      holders.content[0]?.player.id !== payload.player.id
    ) {
      return null;
    }

    return {
      title: renderTemplate(firstCompletion.messageTemplate, templateVars(payload, milestone)),
      color: firstCompletion.color,
      presets: QUIET_UP,
    };
  }

  private async checkRare(
    payload: MilestoneCompletedPayload,
    milestone: MilestonePayloadEntry
  ): Promise<TriggerResult | null> {
    const { rare } = this.cfg;

    const stats = await getCompletionStatsById(milestone.id);
    if (
      !stats ||
      stats.totalPlayers < rare.minPlayersToCount ||
      stats.completionPercentage >= rare.percentageThreshold
    ) {
      return null;
    }

    const vars = {
      ...templateVars(payload, milestone),
      percentage: stats.completionPercentage.toFixed(2),
    };
    return {
      title: renderTemplate(rare.messageTemplate, vars),
      subtitle: renderTemplate(rare.subtitleTemplate, vars),
      color: rare.color,
      presets: NORMAL_UP,
    };
  }

  private tierTrigger(
    payload: MilestoneCompletedPayload,
    milestone: MilestonePayloadEntry
  ): TriggerResult {
    const { diamondPlus } = this.cfg;
    const high = diamondPlus.tiers.includes(milestone.tier);
    return {
      title: renderTemplate(diamondPlus.messageTemplate, templateVars(payload, milestone)),
      color: high ? diamondPlus.color : diamondPlus.otherTierColor,
      presets: high ? NORMAL_UP : EVERYTHING,
    };
  }

  private async buildSetCard(
    payload: MilestoneCompletedPayload,
    set: MilestoneSetPayloadEntry
  ): Promise<MilestoneSetCardData> {
    const { setCompletion } = this.cfg;
    const level = await getUserLevel(payload.player.id).then(
      (res) => res.level,
      () => undefined
    );

    return {
      user: userRef(payload),
      set: {
        title: set.title,
        description: set.description,
        bonusXp: set.bonusXp,
      },
      title: renderTemplate(setCompletion.messageTemplate, {
        playerName: payload.player.name,
        setTitle: set.title,
        bonusXp: set.bonusXp,
      }),
      accentColor: setCompletion.color,
      level,
    };
  }

  private async buildCard(
    payload: MilestoneCompletedPayload,
    milestone: MilestonePayloadEntry,
    trigger: TriggerResult
  ): Promise<MilestoneCardData> {
    const [levelResult, categoryResult] = await Promise.allSettled([
      getUserLevel(payload.player.id),
      getCategoryById(milestone.categoryId),
    ]);

    return {
      user: userRef(payload),
      milestone: {
        title: milestone.title,
        description: milestone.description,
        tier: milestone.tier,
        iconGroup: milestone.iconGroup,
        querySpec: milestone.querySpec,
        xp: milestone.xp,
      },
      title: trigger.title,
      subtitle: trigger.subtitle,
      accentColor: trigger.color,
      category: categoryResult.status === "fulfilled" ? categoryResult.value : undefined,
      level: levelResult.status === "fulfilled" ? levelResult.value.level : undefined,
    };
  }

  private isBurst(): boolean {
    const now = Date.now();

    this.arrivals.push(now);
    while (this.arrivals.length > 0 && this.arrivals[0] < now - BURST_WINDOW_MS) {
      this.arrivals.shift();
    }

    const bursting = this.arrivals.length > MAX_PAYLOADS_PER_MINUTE;
    if (bursting && !this.burstActive) {
      console.log(
        `[MilestoneFeed] Recalc-shaped burst (>${MAX_PAYLOADS_PER_MINUTE} payloads/min), dropping payloads until it subsides`
      );
    } else if (!bursting && this.burstActive) {
      console.log("[MilestoneFeed] Burst subsided, resuming");
    }
    this.burstActive = bursting;
    return bursting;
  }
}
