import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  type Client,
} from "discord.js";
import { getCampaignProgress } from "../api/campaigns.js";
import { getCategoryById } from "../api/categories.js";
import { getUserLevel } from "../api/users.js";
import type { Preset } from "../db.js";
import { CAMPAIGN_RULES, NORMAL_UP, QUIET_UP } from "../presets.js";
import type {
  CampaignFeedFrame,
  CampaignProgressResponse,
} from "../types/api.js";
import {
  renderCampaignCard,
  type CampaignCardData,
} from "../utils/campaign-card-renderer.js";
import { WEBSITE_URL } from "../utils/embeds.js";
import { feedSearchLine } from "../utils/templates.js";
import {
  CAMPAIGN_COMPLETED,
  CampaignMilestoneTracker,
  NODE_COMPLETED,
  buildCompletionCardData,
  buildMilestoneCardData,
  campaignCategoryId,
  ignoredLabelSet,
  isAnnounceableCompletion,
  isEligibleForMilestones,
  milestoneRuleFor,
  needsProgressLookup,
  type MilestoneCandidate,
} from "./campaign-rules.js";
import { Dedupe, clanIdsOf, dispatch, isStale, type FeedMessage } from "./feed.js";

async function campaignMessage(card: CampaignCardData, fileName: string): Promise<FeedMessage> {
  const result = await renderCampaignCard(card);
  return {
    content: feedSearchLine(
      [card.user.name],
      [card.campaign.name, card.milestone?.label ?? "Completed"],
      [card.category?.name]
    ),
    files: [new AttachmentBuilder(result.image, { name: fileName })],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setLabel("Campaign")
          .setStyle(ButtonStyle.Link)
          .setURL(`${WEBSITE_URL}/campaigns/${card.campaign.slug}`),
        new ButtonBuilder().setLabel("Profile").setStyle(ButtonStyle.Link).setURL(result.profileUrl)
      ),
    ],
  };
}

export class CampaignFeed {
  private readonly cfg = CAMPAIGN_RULES;
  private readonly dedupe = new Dedupe();
  private readonly tracker = new CampaignMilestoneTracker();

  constructor(private readonly client: Client) {}

  async handleFrame(frame: CampaignFeedFrame): Promise<void> {
    if (!frame.player) return;
    if (isStale(frame.completedAt)) return;

    if (frame.type === NODE_COMPLETED) {
      await this.handleNodeCompleted(frame);
      return;
    }
    if (frame.type === CAMPAIGN_COMPLETED) {
      await this.handleCampaignCompleted(frame);
    }
  }

  private async handleNodeCompleted(frame: CampaignFeedFrame): Promise<void> {
    if (!isEligibleForMilestones(frame, this.cfg)) return;
    if (!needsProgressLookup(frame)) return;

    const progress = await this.fetchProgress(frame);
    if (!progress) return;

    const candidates = this.tracker.candidates(
      frame.player!.id,
      progress,
      frame.node?.id,
      ignoredLabelSet(this.cfg)
    );

    for (const candidate of candidates) {
      await this.postMilestone(frame, candidate, progress);
    }
  }

  private async postMilestone(
    frame: CampaignFeedFrame,
    candidate: MilestoneCandidate,
    progress: CampaignProgressResponse
  ): Promise<void> {
    const rule = milestoneRuleFor(frame, candidate.label, this.cfg);
    if (!rule) return;

    const key = `${frame.player!.id}:${frame.campaign.id}:${candidate.label.toLowerCase()}`;
    if (!this.dedupe.first(key)) return;

    await this.post(frame, NORMAL_UP, async () => {
      const [level, category] = await Promise.all([
        this.resolveLevel(frame),
        getCategoryById(campaignCategoryId(frame, candidate.entry.node)).catch(() => undefined),
      ]);
      return campaignMessage(
        buildMilestoneCardData(frame, candidate, rule, this.cfg, { level, category, progress }),
        "campaign-milestone.png"
      );
    });
  }

  private async handleCampaignCompleted(frame: CampaignFeedFrame): Promise<void> {
    if (!isAnnounceableCompletion(frame)) return;
    if (!this.dedupe.first(`${frame.player!.id}:${frame.campaign.id}:complete`)) return;

    await this.post(frame, QUIET_UP, async () => {
      const [progress, level, category] = await Promise.all([
        this.fetchProgress(frame),
        this.resolveLevel(frame),
        getCategoryById(campaignCategoryId(frame)).catch(() => undefined),
      ]);
      return campaignMessage(
        buildCompletionCardData(frame, this.cfg, { level, category, progress }),
        "campaign-complete.png"
      );
    });
  }

  private post(
    frame: CampaignFeedFrame,
    presets: readonly Preset[],
    build: () => Promise<FeedMessage>
  ): Promise<void> {
    return dispatch(this.client, {
      feed: "campaign",
      presets,
      playerId: frame.player!.id,
      clanIds: clanIdsOf(frame.player!),
      build,
    });
  }

  private async fetchProgress(
    frame: CampaignFeedFrame
  ): Promise<CampaignProgressResponse | null> {
    try {
      return await getCampaignProgress(frame.campaign.slug, frame.player!.id);
    } catch (err) {
      console.error(
        `[CampaignFeed] Failed to fetch progress for ${frame.campaign.slug}:`,
        err
      );
      return null;
    }
  }

  private resolveLevel(frame: CampaignFeedFrame): Promise<number | undefined> {
    return getUserLevel(frame.player!.id).then(
      (res) => res.level,
      () => undefined
    );
  }
}
