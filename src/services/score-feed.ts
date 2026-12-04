import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  type Client,
} from "discord.js";
import { getCategoryById } from "../api/categories.js";
import { getMapDifficultyComplexity, getMapLeaderboard, getUserHistoricScores, getUserScores } from "../api/scores.js";
import { getCategoryLeaderboardAt, getUserCategoryStatistics, getUserStatsDiff } from "../api/statistics.js";
import { getUserLevel } from "../api/users.js";
import type { Preset } from "../db.js";
import {
  EVERYTHING,
  NORMAL_UP,
  QUIET_ONLY,
  QUIET_TOP_RANK,
  QUIET_UP,
  SCORE_RULES,
} from "../presets.js";
import { dispatch, type FeedMessage } from "./feed.js";
import type { ScoreResponse, UserCategoryStatisticsResponse } from "../types/api.js";
import type { TopRankCategoryRules } from "../types/rules.js";
import { CATEGORY_HEX, formatDifficulty } from "../utils/canvas-utils.js";
import { renderFeedCard, type FeedCardData } from "../utils/feed-card-renderer.js";
import { feedSearchLine, renderTemplate } from "../utils/templates.js";

interface ScoreCard {
  card: FeedCardData;
  presets: readonly Preset[];
}

function commonVars(
  score: ScoreResponse,
  categoryName = ""
): Record<string, string | number> {
  return {
    playerName: score.userName,
    ap: score.ap.toFixed(2),
    accuracy: (score.accuracy * 100).toFixed(2),
    songName: score.songName,
    songAuthor: score.songAuthor,
    mapAuthor: score.mapAuthor,
    difficulty: score.difficulty,
    rank: score.rank,
    categoryName,
    streak115: score.streak115,
    score: score.score,
  };
}

const STATS_POLL_INTERVAL = 300;
const STATS_POLL_MAX_ATTEMPTS = 20;

async function waitForFreshStats(
  userId: string,
  categoryCode: string,
  scoreCreatedAt: string
): Promise<UserCategoryStatisticsResponse> {
  const scoreTime = new Date(scoreCreatedAt).getTime();
  let last: UserCategoryStatisticsResponse | null = null;

  for (let i = 0; i < STATS_POLL_MAX_ATTEMPTS; i++) {
    const stats = await getUserCategoryStatistics(userId, categoryCode);
    last = stats;
    const createdAt = new Date(stats.createdAt).getTime();
    const updatedAt = new Date(stats.updatedAt).getTime();
    if (createdAt >= scoreTime && updatedAt > createdAt) return stats;
    await new Promise((r) => setTimeout(r, STATS_POLL_INTERVAL));
  }

  return last ?? getUserCategoryStatistics(userId, categoryCode);
}

async function attempt<T>(check: Promise<T>, fallback: T): Promise<T> {
  try {
    return await check;
  } catch (err) {
    console.error("[ScoreFeed] Trigger check failed:", err);
    return fallback;
  }
}

async function scoreMessage(card: FeedCardData): Promise<FeedMessage> {
  const result = await renderFeedCard(card);

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setLabel("Profile").setStyle(ButtonStyle.Link).setURL(result.profileUrl),
    new ButtonBuilder().setLabel("Map").setStyle(ButtonStyle.Link).setURL(result.mapUrl)
  );
  if (result.replayUrl) {
    row.addComponents(
      new ButtonBuilder().setLabel("Replay").setStyle(ButtonStyle.Link).setURL(result.replayUrl)
    );
  }

  const s = card.score;
  return {
    content: feedSearchLine(
      [s.userName],
      [`${(s.accuracy * 100).toFixed(2)}%`, `${s.ap.toFixed(2)} AP`],
      [s.songName, s.songAuthor, formatDifficulty(s.difficulty)],
      [`115S: ${s.streak115}`]
    ),
    files: [new AttachmentBuilder(result.image, { name: "score-feed.png" })],
    components: [row],
  };
}

export class ScoreFeed {
  private readonly cfg = SCORE_RULES;
  private readonly topRankAnnounced = new Set<string>();

  constructor(private readonly client: Client) {}

  async handleScore(score: ScoreResponse): Promise<void> {
    if (score.rank === 0) return;

    let extras: Promise<Pick<FeedCardData, "level" | "complexity">> | undefined;
    const enrich = () =>
      (extras ??= Promise.allSettled([
        getUserLevel(score.userId),
        getMapDifficultyComplexity(score.mapId, score.mapDifficultyId),
      ]).then(([level, complexity]) => ({
        level: level.status === "fulfilled" ? level.value.level : undefined,
        complexity: complexity.status === "fulfilled" ? complexity.value : undefined,
      })));

    for (const { card, presets } of await this.cards(score)) {
      await dispatch(this.client, {
        feed: "score",
        presets,
        playerId: score.userId,
        build: async () => scoreMessage(Object.assign(card, await enrich())),
      });
    }
  }

  private async cards(score: ScoreResponse): Promise<ScoreCard[]> {
    const cards: ScoreCard[] = [];

    const loud =
      (await attempt(this.checkFirstMilestone(score), null)) ??
      (await attempt(this.checkAllScoresAbove(score), null));
    if (loud) cards.push({ card: loud, presets: NORMAL_UP });

    const rankOne = await attempt(this.checkRankOne(score), null);
    if (rankOne) cards.push({ card: rankOne, presets: loud ? QUIET_ONLY : QUIET_UP });

    const [underdog, topRank] = await Promise.all([
      attempt(this.checkUnderdog(score), null),
      attempt(this.checkTopRank(score), []),
    ]);
    if (underdog) cards.push({ card: underdog, presets: NORMAL_UP });
    cards.push(...topRank);

    if (!loud && !rankOne && topRank.length === 0) {
      const streak = await attempt(this.checkStreak(score), null);
      if (streak) cards.push({ card: streak, presets: NORMAL_UP });
    }

    if (!cards.some((c) => c.presets.includes("everything"))) {
      const category = await attempt(getCategoryById(score.categoryId), undefined);
      const rule = category && score.weightedAp === score.ap ? this.cfg.topPlay : this.cfg.everyScore;
      cards.push({
        card: {
          score,
          title: renderTemplate(rule.messageTemplate, commonVars(score, category?.name)),
          accentColor: rule.embedColor,
          category,
        },
        presets: EVERYTHING,
      });
    }

    return cards;
  }

  private async checkFirstMilestone(
    score: ScoreResponse
  ): Promise<FeedCardData | null> {
    const { firstMilestone } = this.cfg;
    const enabledThresholds = firstMilestone.thresholds
      .filter((t) => score.ap >= t.ap)
      .sort((a, b) => b.ap - a.ap);

    if (enabledThresholds.length === 0) return null;

    const [overallPage, categoryPage] = await Promise.all([
      getUserScores(score.userId, { size: 2, sort: "ap,desc" }),
      getUserScores(score.userId, { categoryId: score.categoryId, size: 2, sort: "ap,desc" }),
    ]);

    const category = await getCategoryById(score.categoryId);

    const overallTop = overallPage.content[0];
    const prevOverallAp = overallPage.content.length > 1 ? overallPage.content[1].ap : 0;
    const isNewOverallTop = overallTop?.id === score.id;
    const overallMatched = isNewOverallTop
      ? enabledThresholds.find((t) => prevOverallAp < t.ap)
      : undefined;

    if (overallMatched) {
      const prevOnMap = await this.getPreviousApOnMap(score);
      if (prevOnMap >= overallMatched.ap) return null;

      const vars = {
        ...commonVars(score, category?.name),
        threshold: overallMatched.ap,
        firstEverLabel: "ever",
      };
      return {
        score,
        title: renderTemplate(overallMatched.messageTemplate, vars),
        accentColor: overallMatched.embedColor ?? firstMilestone.embedColor,
        loud: true,
        category,
      };
    }

    const categoryTop = categoryPage.content[0];
    if (!categoryTop || categoryTop.id !== score.id) return null;

    const prevCatAp = categoryPage.content.length > 1 ? categoryPage.content[1].ap : 0;
    const catMatched = enabledThresholds.find((t) => prevCatAp < t.ap);
    if (!catMatched) return null;

    const prevOnMap = await this.getPreviousApOnMap(score);
    if (prevOnMap >= catMatched.ap) return null;

    const vars = {
      ...commonVars(score, category?.name),
      threshold: catMatched.ap,
      firstEverLabel: category ? `in ${category.name}` : "ever",
    };
    return {
      score,
      title: renderTemplate(catMatched.messageTemplate, vars),
      accentColor: catMatched.embedColor ?? firstMilestone.embedColor,
      loud: true,
      category,
    };
  }

  private async getPreviousApOnMap(score: ScoreResponse): Promise<number> {
    try {
      const history = await getUserHistoricScores(
        score.userId,
        score.mapDifficultyId,
        { amount: 30, unit: "d" }
      );
      const previous = history.filter((s) => s.id !== score.id);
      if (previous.length === 0) return 0;
      return Math.max(...previous.map((s) => s.ap));
    } catch {
      return 0;
    }
  }

  private async checkAllScoresAbove(
    score: ScoreResponse
  ): Promise<FeedCardData | null> {
    const { allScoresAbove } = this.cfg;
    if (score.ap < allScoresAbove.apThreshold) return null;

    const category = await getCategoryById(score.categoryId);
    const vars = commonVars(score, category?.name);

    return {
      score,
      title: renderTemplate(allScoresAbove.messageTemplate, vars),
      accentColor: allScoresAbove.embedColor,
      category,
    };
  }

  private async checkUnderdog(
    score: ScoreResponse
  ): Promise<FeedCardData | null> {
    const { underdog } = this.cfg;
    if (score.rank > underdog.mapRankThreshold) return null;

    const category = await getCategoryById(score.categoryId);
    if (!category) return null;
    const stats = await getUserCategoryStatistics(score.userId, category.code);

    if (stats.ranking < underdog.minCategoryRank) return null;

    const vars = {
      ...commonVars(score, category?.name),
      categoryRank: stats.ranking,
    };

    return {
      score,
      title: renderTemplate(underdog.messageTemplate, vars),
      accentColor: underdog.embedColor,
      category,
    };
  }

  private async checkRankOne(
    score: ScoreResponse
  ): Promise<FeedCardData | null> {
    if (score.rank !== 1) return null;

    const category = await getCategoryById(score.categoryId);
    const vars = commonVars(score, category?.name);

    let extraInfo: string | undefined;
    const leaderboard = await getMapLeaderboard(score.mapDifficultyId, {
      page: 0,
      size: 2,
      sort: "score,desc",
    });
    const previous = leaderboard.content.find(
      (s) => s.rank === 2 && s.userId !== score.userId
    );
    if (previous) {
      extraInfo = `Sniped ${previous.userName}, who had ${previous.ap.toFixed(2)} AP at ${(previous.accuracy * 100).toFixed(2)}%`;
    }

    return {
      score,
      title: renderTemplate(this.cfg.rankOne.messageTemplate, vars),
      accentColor: this.cfg.rankOne.embedColor,
      loud: true,
      category,
      extraInfo,
    };
  }

  private async checkTopRank(score: ScoreResponse): Promise<ScoreCard[]> {
    const { topRank } = this.cfg;
    const scoreCategory = await getCategoryById(score.categoryId);

    const categoriesToCheck = topRank.categories.filter(
      (c) => c.categoryCode === scoreCategory?.code || c.categoryCode === "overall"
    );

    const results = await Promise.all(
      categoriesToCheck.map((cat) => this.checkTopRankForCategory(score, cat, scoreCategory))
    );

    return results.filter((e): e is ScoreCard => e !== null);
  }

  private async checkTopRankForCategory(
    score: ScoreResponse,
    catConfig: TopRankCategoryRules,
    mapCategory: { code: string; name: string } | undefined
  ): Promise<ScoreCard | null> {
    const { topRank } = this.cfg;

    const stats = await waitForFreshStats(score.userId, catConfig.categoryCode, score.createdAt);
    const diff = await getUserStatsDiff(score.userId, catConfig.categoryCode);

    const currentRank = stats.ranking;
    const previousRank = diff ? currentRank - diff.rankingDiff : currentRank;
    if (currentRank === previousRank) return null;

    const keyPrefix = `${score.userId}:${catConfig.categoryCode}:`;
    for (const key of this.topRankAnnounced) {
      if (!key.startsWith(keyPrefix)) continue;
      const rest = key.slice(keyPrefix.length);
      const rankStr = rest.startsWith("detail:") ? rest.slice(7) : rest;
      const rank = Number(rankStr);
      if (Number.isFinite(rank) && currentRank > rank) {
        this.topRankAnnounced.delete(key);
      }
    }

    const catName = (await getCategoryById(stats.categoryId))?.name ?? catConfig.categoryCode;
    const accent = catConfig.embedColor ?? CATEGORY_HEX[catConfig.categoryCode] ?? CATEGORY_HEX.overall;
    const isDetail = currentRank <= topRank.detailThreshold;
    const showPassed = currentRank <= topRank.passedThreshold;

    let passedInfo = "";
    if (showPassed) {
      try {
        const passed = await getCategoryLeaderboardAt(stats.categoryId, currentRank + 1);
        if (passed && passed.userId !== score.userId) {
          passedInfo = ` and passed ${passed.userName}`;
        }
      } catch {}
    }

    const subtitleVars = {
      categoryRank: currentRank,
      previousRank,
      categoryName: catName,
      passedInfo,
    };

    if (isDetail) {
      const key = `${score.userId}:${catConfig.categoryCode}:detail:${currentRank}`;
      if (this.topRankAnnounced.has(key)) return null;
      this.topRankAnnounced.add(key);

      const vars = {
        ...commonVars(score, catName),
        categoryRank: currentRank,
        previousRank,
        categoryName: catName,
      };

      return {
        card: {
          score,
          title: renderTemplate(topRank.detailMessageTemplate, vars),
          accentColor: accent,
          category: mapCategory,
          subtitle: renderTemplate(topRank.detailSubtitleTemplate, subtitleVars),
        },
        presets: QUIET_UP,
      };
    }

    const crossed = topRank.thresholds
      .filter((t) => currentRank <= t.rank && previousRank > t.rank)
      .sort((a, b) => a.rank - b.rank);

    if (crossed.length === 0) return null;

    const best = crossed.find((t) => {
      const k = `${score.userId}:${catConfig.categoryCode}:${t.rank}`;
      return !this.topRankAnnounced.has(k);
    });
    if (!best) return null;

    const key = `${score.userId}:${catConfig.categoryCode}:${best.rank}`;
    this.topRankAnnounced.add(key);
    for (const t of crossed) {
      if (t.rank > best.rank) {
        this.topRankAnnounced.add(`${score.userId}:${catConfig.categoryCode}:${t.rank}`);
      }
    }

    const vars = {
      ...commonVars(score, catName),
      topRank: best.rank,
      categoryRank: currentRank,
      categoryName: catName,
    };

    return {
      card: {
        score,
        title: renderTemplate(best.messageTemplate, vars),
        accentColor: accent,
        category: mapCategory,
        subtitle: showPassed ? renderTemplate(topRank.thresholdSubtitleTemplate, subtitleVars) : undefined,
      },
      presets: best.rank <= QUIET_TOP_RANK ? QUIET_UP : NORMAL_UP,
    };
  }

  private async checkStreak(
    score: ScoreResponse
  ): Promise<FeedCardData | null> {
    const { streak } = this.cfg;

    const category = await getCategoryById(score.categoryId);

    const match = streak.categoryThresholds.find(
      (ct) => ct.categoryCode === category?.code
    );
    if (!match) return null;
    if (score.streak115 < match.threshold) return null;

    const vars = commonVars(score, category?.name);

    return {
      score,
      title: renderTemplate(streak.messageTemplate, vars),
      accentColor: streak.embedColor,
      category,
    };
  }
}
