import type { CrateFeedFrame } from "../types/api.js";
import type { CrateFeedRules } from "../types/rules.js";
import {
  itemTypeLabel,
  rarityLabel,
  type CrateCardData,
} from "../utils/crate-card-renderer.js";
import { renderTemplate } from "../utils/templates.js";

export function triggeringModifiers(
  frame: CrateFeedFrame,
  cfg: Pick<CrateFeedRules, "ignoredModifiers">
): string[] {
  const ignored = new Set(
    cfg.ignoredModifiers.map((k) => k.toLowerCase())
  );
  return frame.open.reward.modifiers
    .map((m) => m.key)
    .filter((key) => !ignored.has(key.toLowerCase()));
}

export function isNoteworthyOpen(
  frame: CrateFeedFrame,
  cfg: CrateFeedRules
): boolean {
  const rarity = frame.open.reward.item.rarity.toLowerCase();
  const allowed = new Set(cfg.rarities.map((r) => r.toLowerCase()));
  if (allowed.has(rarity)) return true;

  return triggeringModifiers(frame, cfg).length > 0;
}

function crateTemplateVars(
  frame: CrateFeedFrame
): Record<string, string | number> {
  const { player, open } = frame;
  const reward = open.reward;
  const rarity = rarityLabel(reward.item.rarity);

  return {
    playerName: player.name,
    rarity,
    article: /^[aeiou]/i.test(rarity) ? "an" : "a",
    itemName: reward.item.name,
    itemType: itemTypeLabel(reward.item.typeKey),
    crateName: open.crate.name,
    effectName: reward.unusualEffect?.name ?? "",
    modifiers: reward.modifiers
      .filter((m) => m.key !== "normal")
      .map((m) => m.name)
      .join(", "),
    serialNumber: reward.serialNumber ?? "",
  };
}

export function buildCrateCardData(
  frame: CrateFeedFrame,
  cfg: Pick<CrateFeedRules, "messageTemplate" | "unusualSubtitleTemplate">,
  level?: number
): CrateCardData {
  const { player, open } = frame;
  const reward = open.reward;
  const vars = crateTemplateVars(frame);

  const title = renderTemplate(cfg.messageTemplate, vars);
  const subtitle =
    reward.unusualEffect
      ? renderTemplate(cfg.unusualSubtitleTemplate, vars)
      : undefined;

  return {
    user: {
      id: player.id,
      name: player.name,
      country: player.country,
      avatarUrl: player.cdnAvatarUrl ?? player.avatarUrl,
    },
    crate: {
      name: open.crate.name,
    },
    reward: {
      name: reward.item.name,
      description: reward.item.description,
      iconUrl: reward.item.iconUrl,
      typeKey: reward.item.typeKey,
      rarity: reward.item.rarity,
      worth: reward.item.worth,
      serialNumber: reward.serialNumber,
      quantity: reward.quantity,
      modifiers: reward.modifiers,
      unusualEffect: reward.unusualEffect,
    },
    title,
    subtitle,
    level,
  };
}

export function parseCrateFrame(raw: unknown): CrateFeedFrame | null {
  const frame = raw as CrateFeedFrame | null;
  if (frame?.type !== "crate_opened") return null;
  if (!frame.player || !frame.open?.reward?.item) {
    console.warn("[CrateFeed] Dropping malformed crate_opened frame");
    return null;
  }
  return frame;
}
