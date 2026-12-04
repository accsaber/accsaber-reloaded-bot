import type { Preset } from "./db.js";
import type {
  CampaignFeedRules,
  CrateFeedRules,
  MilestoneFeedRules,
  MissionFeedRules,
  ScoreFeedRules,
} from "./types/rules.js";

export const QUIET_UP: readonly Preset[] = ["quiet", "normal", "everything"];
export const NORMAL_UP: readonly Preset[] = ["normal", "everything"];
export const EVERYTHING: readonly Preset[] = ["everything"];
export const QUIET_ONLY: readonly Preset[] = ["quiet"];

export const QUIET_TOP_RANK = 25;
export const MAX_EVENT_AGE_SECONDS = 600;

export const CLAN_PRESETS: Record<string, readonly Preset[]> = {
  war_ended: QUIET_UP,
  season_closed: QUIET_UP,
  war_declared: NORMAL_UP,
  alliance_formed: NORMAL_UP,
  alliance_ended: NORMAL_UP,
  rival_declared: NORMAL_UP,
  leveled_up: NORMAL_UP,
  clan_founded: EVERYTHING,
  war_break: EVERYTHING,
  mission_completed: EVERYTHING,
  member_joined: EVERYTHING,
  member_left: EVERYTHING,
};

export const SCORE_RULES: ScoreFeedRules = {
  firstMilestone: {
    embedColor: "#f97316",
    thresholds: [
      { ap: 700, messageTemplate: "Broke 700 AP for the first time {firstEverLabel}!" },
      { ap: 800, messageTemplate: "Pushed past 800 AP for the first time {firstEverLabel}!" },
      { ap: 900, messageTemplate: "Cracked 900 AP for the first time {firstEverLabel}!" },
      { ap: 1000, messageTemplate: "Reached 1000 AP for the first time {firstEverLabel}!" },
      { ap: 1100, messageTemplate: "Smashed through 1100 AP for the first time {firstEverLabel}!" },
    ],
  },
  allScoresAbove: {
    apThreshold: 1060,
    embedColor: "#38bdf8",
    messageTemplate: "Just set a massive {ap} AP score!",
  },
  underdog: {
    embedColor: "#22c55e",
    mapRankThreshold: 5,
    minCategoryRank: 50,
    messageTemplate: "Snatched #{rank} on this map while ranked #{categoryRank} in {categoryName}!",
  },
  rankOne: {
    embedColor: "#ffd700",
    messageTemplate: "Took #1 on this map!",
  },
  topRank: {
    categories: [
      { categoryCode: "overall", embedColor: "#f5b800" },
      { categoryCode: "standard_acc", embedColor: "#3b82f6" },
      { categoryCode: "true_acc", embedColor: "#22c55e" },
      { categoryCode: "tech_acc", embedColor: "#ef4444" },
    ],
    detailThreshold: 10,
    passedThreshold: 50,
    detailMessageTemplate: "Climbed to #{categoryRank} in {categoryName}!",
    detailSubtitleTemplate: "Up from #{previousRank}{passedInfo}",
    thresholdSubtitleTemplate: "Now #{categoryRank}{passedInfo}",
    thresholds: [
      { rank: 10, messageTemplate: "Is now a top 10 player in {categoryName}!" },
      { rank: 25, messageTemplate: "Stormed into the top 25 in {categoryName}!" },
      { rank: 50, messageTemplate: "Fought their way into the top 50 in {categoryName}!" },
      { rank: 100, messageTemplate: "Broke into the top 100 in {categoryName}!" },
      { rank: 200, messageTemplate: "Climbed into the top 200 in {categoryName}!" },
      { rank: 300, messageTemplate: "Made it into the top 300 in {categoryName}!" },
    ],
  },
  streak: {
    embedColor: "#e066ff",
    categoryThresholds: [
      { categoryCode: "tech_acc", threshold: 8 },
      { categoryCode: "standard_acc", threshold: 10 },
      { categoryCode: "true_acc", threshold: 12 },
    ],
    messageTemplate: "Hit {streak115} 115s in a row!",
  },
  everyScore: {
    embedColor: "#6b7280",
    messageTemplate: "Set a new best!",
  },
  topPlay: {
    embedColor: "#7ac98c",
    messageTemplate: "Achieved a new top play in {categoryName}!",
  },
};

export const MILESTONE_RULES: MilestoneFeedRules = {
  firstCompletion: {
    messageTemplate: "The first player ever to unlock this {milestoneType}!",
    color: "#FFD700",
  },
  rare: {
    percentageThreshold: 0.1,
    minPlayersToCount: 100,
    messageTemplate: "Unlocked a rare {milestoneType}!",
    subtitleTemplate: "Only {percentage}% of players have it",
    color: "#e066ff",
  },
  diamondPlus: {
    tiers: ["diamond", "apex"],
    messageTemplate: "Unlocked a {tier} {milestoneType}!",
    color: "#5DADE2",
    otherTierColor: "#6b7280",
  },
  setCompletion: {
    messageTemplate: "Completed a whole milestone set!",
    color: "#ec4899",
  },
};

export const MISSION_RULES: MissionFeedRules = {
  loudBands: ["extreme"],
  messageTemplate: "Beat {article} {band} {pool} mission!",
};

export const CRATE_RULES: CrateFeedRules = {
  quietRarities: ["mythic"],
  rarities: ["legendary", "mythic"],
  ignoredModifiers: ["normal", "founders"],
  messageTemplate: "Pulled {article} {rarity} {itemType} from {crateName}!",
  unusualSubtitleTemplate: "And it's unusual, with the {effectName} effect!",
};

export const CAMPAIGN_RULES: CampaignFeedRules = {
  sealMilestone: {
    campaignSlug: "acc-champ-community-campaign",
    labels: ["Mercenary", "Acc Champ", "Elder", "God", "Celestial"],
    messageTemplate: "Earned a seal in {campaignName}!",
    color: "#f59e0b",
  },
  milestone: {
    ignoredLabels: ["start"],
    messageTemplate: "Hit a checkpoint in {campaignName}!",
    color: "#36cfb0",
  },
  completion: {
    messageTemplate: "Finished a whole campaign by {creatorName}!",
    color: "#22c55e",
  },
};
