import { PermissionFlagsBits, type Guild, type GuildMember } from "discord.js";
import { Colors } from "./embeds.js";

interface LevelTier {
  name: keyof typeof Colors.levelTier;
  min: number;
  max: number;
  color: number;
}

export const LEVEL_TIERS: LevelTier[] = [
  { name: "newcomer", min: 1, max: 9, color: Colors.levelTier.newcomer },
  { name: "apprentice", min: 10, max: 19, color: Colors.levelTier.apprentice },
  { name: "adept", min: 20, max: 29, color: Colors.levelTier.adept },
  { name: "skilled", min: 30, max: 39, color: Colors.levelTier.skilled },
  { name: "expert", min: 40, max: 49, color: Colors.levelTier.expert },
  { name: "master", min: 50, max: 59, color: Colors.levelTier.master },
  { name: "grandmaster", min: 60, max: 69, color: Colors.levelTier.grandmaster },
  { name: "legend", min: 70, max: 79, color: Colors.levelTier.legend },
  { name: "transcendent", min: 80, max: 89, color: Colors.levelTier.transcendent },
  { name: "mythic", min: 90, max: 99, color: Colors.levelTier.mythic },
  { name: "ascendant", min: 100, max: 119, color: Colors.levelTier.ascendant },
  { name: "fabled", min: 120, max: 139, color: Colors.levelTier.fabled },
  { name: "exalted", min: 140, max: 159, color: Colors.levelTier.exalted },
  { name: "titanic", min: 160, max: 179, color: Colors.levelTier.titanic },
  { name: "promethean", min: 180, max: 199, color: Colors.levelTier.promethean },
  { name: "supreme", min: 200, max: Infinity, color: Colors.levelTier.supreme },
];

export function tierLabel(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function getTierForLevel(level: number): LevelTier | undefined {
  return LEVEL_TIERS.find((t) => level >= t.min && level <= t.max);
}

export function roleProblems(guild: Guild, roleIds: Iterable<string>): string[] {
  const me = guild.members.me;
  if (!me?.permissions.has(PermissionFlagsBits.ManageRoles)) {
    return ["Arbot does not have the Manage Roles permission in this server."];
  }
  const problems: string[] = [];
  for (const roleId of roleIds) {
    const role = guild.roles.cache.get(roleId);
    if (!role) {
      problems.push(`A mapped role no longer exists (${roleId}).`);
    } else if (role.managed || me.roles.highest.comparePositionTo(role) <= 0) {
      problems.push(`Arbot's role is not above ${role}.`);
    }
  }
  return problems;
}

export function roleProblemText(problems: string[]): string {
  return `${problems.join("\n")}\n\nIn Server Settings, Roles, drag Arbot's role above the roles it gives out.`;
}

interface RoleSyncResult {
  tier: LevelTier;
  added: boolean;
  removed: string[];
}

export async function syncLevelRoles(
  member: GuildMember,
  level: number,
  roles: Map<string, string>
): Promise<RoleSyncResult | null> {
  const tier = getTierForLevel(level);
  if (!tier) return null;

  const tierRoleIds = LEVEL_TIERS.map((t) => roles.get(t.name)).filter(Boolean);
  const correctRoleId = roles.get(tier.name);

  const removed: string[] = [];
  for (const [, role] of member.roles.cache) {
    if (role.id === correctRoleId || !tierRoleIds.includes(role.id)) continue;
    await member.roles.remove(role);
    removed.push(role.name);
  }

  let added = false;
  if (correctRoleId && !member.roles.cache.has(correctRoleId)) {
    await member.roles.add(correctRoleId);
    added = true;
  }

  return { tier, added, removed };
}
