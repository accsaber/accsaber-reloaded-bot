import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  type Client,
} from "discord.js";
import { getUserLevel } from "../api/users.js";
import type { Preset } from "../db.js";
import { CRATE_RULES, EVERYTHING, NORMAL_UP, QUIET_UP } from "../presets.js";
import type { CrateFeedFrame } from "../types/api.js";
import { rarityLabel, renderCrateCard } from "../utils/crate-card-renderer.js";
import { feedSearchLine } from "../utils/templates.js";
import { buildCrateCardData, isNoteworthyOpen } from "./crate-rules.js";
import { Dedupe, clanIdsOf, dispatch, isStale, type FeedMessage } from "./feed.js";

function presetsFor(frame: CrateFeedFrame): readonly Preset[] {
  if (CRATE_RULES.quietRarities.includes(frame.open.reward.item.rarity.toLowerCase())) return QUIET_UP;
  return isNoteworthyOpen(frame, CRATE_RULES) ? NORMAL_UP : EVERYTHING;
}

async function crateMessage(frame: CrateFeedFrame): Promise<FeedMessage> {
  const level = await getUserLevel(frame.player.id).then(
    (res) => res.level,
    () => undefined
  );
  const card = buildCrateCardData(frame, CRATE_RULES, level);
  const result = await renderCrateCard(card);
  return {
    content: feedSearchLine(
      [card.user.name],
      [card.crate.name, card.reward.name, rarityLabel(card.reward.rarity)],
      card.reward.modifiers.map((m) => m.name),
      [card.reward.unusualEffect?.name]
    ),
    files: [new AttachmentBuilder(result.image, { name: "crate-feed.png" })],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setLabel("Profile").setStyle(ButtonStyle.Link).setURL(result.profileUrl)
      ),
    ],
  };
}

export class CrateFeed {
  private readonly dedupe = new Dedupe();

  constructor(private readonly client: Client) {}

  async handleFrame(frame: CrateFeedFrame): Promise<void> {
    if (isStale(frame.open.rolledAt)) return;
    if (!this.dedupe.first(frame.open.id)) return;

    await dispatch(this.client, {
      feed: "crate",
      presets: presetsFor(frame),
      playerId: frame.player.id,
      clanIds: clanIdsOf(frame.player),
      build: () => crateMessage(frame),
    });
  }
}
