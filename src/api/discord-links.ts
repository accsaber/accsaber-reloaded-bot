import type { DiscordLinkResponse } from "../types/api.js";
import { ApiError, apiGet } from "./client.js";

export function getDiscordLink(
  discordId: string
): Promise<DiscordLinkResponse> {
  return apiGet<DiscordLinkResponse>(`/discord/links/${discordId}`);
}

export function findDiscordLink(discordId: string): Promise<DiscordLinkResponse | null> {
  return getDiscordLink(discordId).catch((err) => {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  });
}
