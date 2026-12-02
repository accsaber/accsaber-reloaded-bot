import { DiscordAPIError, RESTJSONErrorCodes, type Client } from "discord.js";
import { TTLMap } from "../api/cache.js";
import { ApiError, apiGet } from "../api/client.js";
import { getUser } from "../api/users.js";
import type { DiscordLinkResponse } from "../types/api.js";

const TTL_MS = 10 * 60 * 1000;

const discordIds = new TTLMap<string | null>(TTL_MS);
const clanIds = new TTLMap<string | null>(TTL_MS);
const memberships = new TTLMap<boolean>(TTL_MS);

export async function discordIdOf(playerId: string): Promise<string | null> {
  const cached = discordIds.get(playerId);
  if (cached !== undefined) return cached;
  const discordId = await apiGet<DiscordLinkResponse>(`/discord/links/user/${playerId}`).then(
    (link) => link.discordId,
    (err) => {
      if (err instanceof ApiError && err.status === 404) return null;
      throw err;
    }
  );
  discordIds.set(playerId, discordId);
  return discordId;
}

export async function playerClanId(playerId: string): Promise<string | null> {
  const cached = clanIds.get(playerId);
  if (cached !== undefined) return cached;
  const clanId = (await getUser(playerId)).clan?.id ?? null;
  clanIds.set(playerId, clanId);
  return clanId;
}

export async function isMember(client: Client, guildId: string, discordId: string): Promise<boolean> {
  const key = `${guildId}:${discordId}`;
  const cached = memberships.get(key);
  if (cached !== undefined) return cached;
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return false;
  const member = await guild.members.fetch({ user: discordId, cache: false, force: true }).then(
    () => true,
    (err) => {
      if (err instanceof DiscordAPIError && err.code === RESTJSONErrorCodes.UnknownMember) return false;
      throw err;
    }
  );
  memberships.set(key, member);
  return member;
}
