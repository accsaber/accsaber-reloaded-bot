import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  type Client,
} from "discord.js";
import { getCategoryById } from "../api/categories.js";
import { getUserLevel } from "../api/users.js";
import { EVERYTHING, MISSION_RULES, NORMAL_UP } from "../presets.js";
import type { MissionCompletedPayload } from "../types/api.js";
import {
  renderMissionCard,
  type MissionCardData,
  BAND_LABEL,
} from "../utils/mission-card-renderer.js";
import { feedSearchLine, renderTemplate } from "../utils/templates.js";
import { Dedupe, dispatch, isStale, type FeedMessage } from "./feed.js";

export class MissionFeed {
  private readonly cfg = MISSION_RULES;
  private readonly dedupe = new Dedupe();

  constructor(private readonly client: Client) {}

  async handlePayload(payload: MissionCompletedPayload): Promise<void> {
    const band = payload.band?.toLowerCase();
    if (!band) return;
    if (isStale(payload.completedAt)) return;
    if (!this.dedupe.first(`${payload.userId}:${payload.missionId}`)) return;

    await dispatch(this.client, {
      feed: "mission",
      presets: this.cfg.loudBands.includes(band) ? NORMAL_UP : EVERYTHING,
      playerId: payload.userId,
      build: () => this.message(payload, band),
    });
  }

  private async message(payload: MissionCompletedPayload, band: string): Promise<FeedMessage> {
    const card = await this.buildCard(payload, band);
    const result = await renderMissionCard(card);
    return {
      content: feedSearchLine(
        [card.user.name],
        [BAND_LABEL[card.mission.band], card.mission.name],
        [card.category?.name]
      ),
      files: [new AttachmentBuilder(result.image, { name: "mission-feed.png" })],
      components: [
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setLabel("Profile").setStyle(ButtonStyle.Link).setURL(result.profileUrl)
        ),
      ],
    };
  }

  private async buildCard(payload: MissionCompletedPayload, band: string): Promise<MissionCardData> {
    const [levelResult, categoryResult] = await Promise.allSettled([
      getUserLevel(payload.userId),
      getCategoryById(payload.categoryId),
    ]);

    const level = levelResult.status === "fulfilled" ? levelResult.value.level : undefined;
    const category =
      categoryResult.status === "fulfilled" ? categoryResult.value : undefined;

    const title = renderTemplate(this.cfg.messageTemplate, {
      playerName: payload.userName,
      pool: payload.pool,
      band,
      article: /^[aeiou]/.test(band) ? "an" : "a",
      missionType: payload.type,
      missionName: payload.templateName,
      categoryName: category?.name ?? "",
    });

    return {
      user: {
        id: payload.userId,
        name: payload.userName,
        country: payload.userCountry,
        avatarUrl: payload.userAvatarUrl,
      },
      mission: {
        name: payload.templateName,
        description: payload.templateDescription,
        band: payload.band,
        xpAwarded: payload.xpAwarded,
      },
      title,
      category,
      level,
    };
  }
}
