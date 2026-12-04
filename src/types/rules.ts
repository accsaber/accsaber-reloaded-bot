export interface MilestoneThresholdRules {
  ap: number;
  messageTemplate: string;
  embedColor?: string;
}

export interface FirstMilestoneRules {
  embedColor: string;
  thresholds: MilestoneThresholdRules[];
}

export interface AllScoresAboveRules {
  apThreshold: number;
  messageTemplate: string;
  embedColor: string;
}

export interface UnderdogRules {
  mapRankThreshold: number;
  minCategoryRank: number;
  messageTemplate: string;
  embedColor: string;
}

export interface RankOneRules {
  messageTemplate: string;
  embedColor: string;
}

export interface TopRankThresholdRules {
  rank: number;
  messageTemplate: string;
}

export interface TopRankCategoryRules {
  categoryCode: string;
  embedColor: string;
}

export interface TopRankRules {
  categories: TopRankCategoryRules[];
  thresholds: TopRankThresholdRules[];
  detailThreshold: number;
  passedThreshold: number;
  detailMessageTemplate: string;
  detailSubtitleTemplate: string;
  thresholdSubtitleTemplate: string;
}

export interface StreakCategoryRules {
  categoryCode: string;
  threshold: number;
}

export interface StreakRules {
  categoryThresholds: StreakCategoryRules[];
  messageTemplate: string;
  embedColor: string;
}

export interface ScoreFeedRules {
  firstMilestone: FirstMilestoneRules;
  allScoresAbove: AllScoresAboveRules;
  underdog: UnderdogRules;
  rankOne: RankOneRules;
  topRank: TopRankRules;
  streak: StreakRules;
  everyScore: RankOneRules;
  topPlay: RankOneRules;
}

export interface MilestoneFirstRule {
  messageTemplate: string;
  color: string;
}

export interface MilestoneRareRule {
  percentageThreshold: number;
  minPlayersToCount: number;
  messageTemplate: string;
  subtitleTemplate: string;
  color: string;
}

export interface MilestoneDiamondPlusRule {
  tiers: string[];
  otherTierColor: string;
  messageTemplate: string;
  color: string;
}

export interface MilestoneSetCompletionRules {
  messageTemplate: string;
  color: string;
}

export interface MilestoneFeedRules {
  firstCompletion: MilestoneFirstRule;
  rare: MilestoneRareRule;
  diamondPlus: MilestoneDiamondPlusRule;
  setCompletion: MilestoneSetCompletionRules;
}

export interface MissionFeedRules {
  loudBands: string[];
  messageTemplate: string;
}

export interface CrateFeedRules {
  quietRarities: string[];
  rarities: string[];
  ignoredModifiers: string[];
  messageTemplate: string;
  unusualSubtitleTemplate: string;
}

export interface CampaignSealMilestoneRule {
  campaignSlug: string;
  labels: string[];
  messageTemplate: string;
  subtitleTemplate?: string;
  color: string;
}

export interface CampaignMilestoneRule {
  ignoredLabels: string[];
  messageTemplate: string;
  subtitleTemplate?: string;
  color: string;
}

export interface CampaignCompletionRule {
  messageTemplate: string;
  subtitleTemplate?: string;
  color: string;
}

export interface CampaignFeedRules {
  sealMilestone: CampaignSealMilestoneRule;
  milestone: CampaignMilestoneRule;
  completion: CampaignCompletionRule;
}

