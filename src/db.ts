import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DATABASE_PATH } from "./env.js";

export const FEEDS = ["score", "milestone", "mission", "crate", "campaign", "clan"] as const;
export const PRESETS = ["quiet", "normal", "everything"] as const;
export const SCOPES = ["members", "clan", "everyone"] as const;
export const PLAYER_ROLE = "player";

export type FeedKey = (typeof FEEDS)[number];
export type Preset = (typeof PRESETS)[number];
export type Scope = (typeof SCOPES)[number];

export interface FeedTarget {
  guildId: string;
  feed: FeedKey;
  channelId: string;
  preset: Preset;
  scope: Scope;
  clanId: string | null;
}

export interface ReactionRoles {
  channelId: string;
  roles: { emoji: string; roleId: string; label: string }[];
}

export interface MainSettings {
  guildId: string;
  supporterRoles: Record<string, string>;
  adminRoleIds: string[];
  reactionRoles: ReactionRoles;
  hubForumChannelId: string;
}

const MAIN_GUILD = "1481714922533683202";

const MAIN_FEEDS: Record<FeedKey, string> = {
  score: "1489213732817997996",
  milestone: "1504804880991125594",
  mission: "1509851271635406898",
  crate: "1528699902668832930",
  campaign: "1528699826114527303",
  clan: "1557899594644463678",
};

const MAIN_ROLES: Record<string, string> = {
  [PLAYER_ROLE]: "1483540679773651086",
  newcomer: "1483606472372785282",
  apprentice: "1483606692548841723",
  adept: "1483606856973946921",
  skilled: "1483606989803360297",
  expert: "1483967899273134284",
  master: "1483968011277959208",
  grandmaster: "1483968100326969344",
  legend: "1483968204979175566",
  transcendent: "1483968326852939937",
  mythic: "1483968401759146124",
  ascendant: "1483968488115798066",
  fabled: "1533152012563251513",
  exalted: "1533152477149528124",
  titanic: "1533152419490562190",
  promethean: "1533152109367791777",
  supreme: "1533152314712395816",
};

const MAIN_SETTINGS: Omit<MainSettings, "hubForumChannelId"> = {
  guildId: MAIN_GUILD,
  supporterRoles: {
    "1508095049232289833": "Bronze",
    "1508095202479308901": "Silver",
    "1508095281777082499": "Gold",
  },
  adminRoleIds: ["1482776177885188287"],
  reactionRoles: {
    channelId: "1484645896997175507",
    roles: [
      { emoji: "📢", roleId: "1485089545073590363", label: "Site Updates" },
      { emoji: "🛠️", roleId: "1485089644680057043", label: "Dev Updates" },
      { emoji: "🗺️", roleId: "1485089681312976996", label: "Ranking Updates" },
      { emoji: "🐛", roleId: "1508429624760074341", label: "Plugin Updates" },
      { emoji: "⛺", roleId: "1508576455309660251", label: "Campaign Updates" },
      { emoji: "🎉", roleId: "1527604733383016538", label: "Event Pings" },
      { emoji: "🛡️", roleId: "1565400350465331393", label: "Clan Updates" },
      { emoji: "📋", roleId: "1565400301094314087", label: "Criteria Updates" },
    ],
  },
};

const values = (rows: string[][]) =>
  rows.map((row) => `(${row.map((v) => `'${v.replaceAll("'", "''")}'`).join(", ")})`).join(", ");

const MIGRATIONS = [
  `CREATE TABLE guild_feeds (
     guild_id TEXT NOT NULL,
     feed TEXT NOT NULL,
     channel_id TEXT NOT NULL,
     preset TEXT NOT NULL,
     scope TEXT NOT NULL,
     clan_id TEXT,
     PRIMARY KEY (guild_id, feed)
   ) WITHOUT ROWID;
   CREATE INDEX idx_guild_feeds_feed ON guild_feeds (feed);
   CREATE TABLE guild_roles (
     guild_id TEXT NOT NULL,
     key TEXT NOT NULL,
     role_id TEXT NOT NULL,
     PRIMARY KEY (guild_id, key)
   ) WITHOUT ROWID;
   CREATE TABLE main_settings (
     key TEXT PRIMARY KEY,
     value TEXT NOT NULL
   ) WITHOUT ROWID;`,
  `INSERT INTO guild_feeds (guild_id, feed, channel_id, preset, scope) VALUES ${values(
    Object.entries(MAIN_FEEDS).map(([feed, channel]) => [MAIN_GUILD, feed, channel, "normal", "everyone"])
  )};
   INSERT INTO guild_roles (guild_id, key, role_id) VALUES ${values(
     Object.entries(MAIN_ROLES).map(([key, role]) => [MAIN_GUILD, key, role])
   )};
   INSERT INTO main_settings (key, value) VALUES ${values(
     Object.entries(MAIN_SETTINGS).map(([key, value]) => [key, JSON.stringify(value)])
   )};`,
  `CREATE TABLE guild_feeds_by_channel (
     guild_id TEXT NOT NULL,
     feed TEXT NOT NULL,
     channel_id TEXT NOT NULL,
     preset TEXT NOT NULL,
     scope TEXT NOT NULL,
     clan_id TEXT,
     PRIMARY KEY (guild_id, feed, channel_id)
   ) WITHOUT ROWID;
   INSERT INTO guild_feeds_by_channel SELECT guild_id, feed, channel_id, preset, scope, clan_id FROM guild_feeds;
   DROP TABLE guild_feeds;
   ALTER TABLE guild_feeds_by_channel RENAME TO guild_feeds;
   CREATE INDEX idx_guild_feeds_feed ON guild_feeds (feed);
   CREATE INDEX idx_guild_feeds_channel ON guild_feeds (channel_id);`,
];

mkdirSync(dirname(DATABASE_PATH), { recursive: true });
const db = new DatabaseSync(DATABASE_PATH);

const version = (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
for (let i = version; i < MIGRATIONS.length; i++) {
  db.exec(`BEGIN; ${MIGRATIONS[i]}; PRAGMA user_version = ${i + 1}; COMMIT;`);
}

const FEED_COLUMNS =
  "guild_id AS guildId, feed, channel_id AS channelId, preset, scope, clan_id AS clanId";

const selectFeedTargets = db.prepare(`SELECT ${FEED_COLUMNS} FROM guild_feeds WHERE feed = ?`);
const selectGuildFeeds = db.prepare(`SELECT ${FEED_COLUMNS} FROM guild_feeds WHERE guild_id = ?`);
const upsertFeed = db.prepare(
  `INSERT INTO guild_feeds (guild_id, feed, channel_id, preset, scope, clan_id) VALUES (?, ?, ?, ?, ?, ?)
   ON CONFLICT (guild_id, feed, channel_id) DO UPDATE SET
     preset = excluded.preset, scope = excluded.scope, clan_id = excluded.clan_id`
);
const deleteFeed = db.prepare(
  "DELETE FROM guild_feeds WHERE guild_id = ? AND feed = ? AND channel_id = COALESCE(?, channel_id)"
);
const deleteChannelFeeds = db.prepare("DELETE FROM guild_feeds WHERE channel_id = ?");
const deleteGuildFeeds = db.prepare("DELETE FROM guild_feeds WHERE guild_id = ?");
const selectRoles = db.prepare("SELECT key, role_id AS roleId FROM guild_roles WHERE guild_id = ?");
const upsertRole = db.prepare(
  `INSERT INTO guild_roles (guild_id, key, role_id) VALUES (?, ?, ?)
   ON CONFLICT (guild_id, key) DO UPDATE SET role_id = excluded.role_id`
);
const deleteGuildRoles = db.prepare("DELETE FROM guild_roles WHERE guild_id = ?");
const selectMain = db.prepare("SELECT value FROM main_settings WHERE key = ?");
const upsertMain = db.prepare(
  `INSERT INTO main_settings (key, value) VALUES (?, ?)
   ON CONFLICT (key) DO UPDATE SET value = excluded.value`
);

export function feedTargets(feed: FeedKey): FeedTarget[] {
  return selectFeedTargets.all(feed) as unknown as FeedTarget[];
}

export function guildFeeds(guildId: string): FeedTarget[] {
  return selectGuildFeeds.all(guildId) as unknown as FeedTarget[];
}

export function saveFeed(target: FeedTarget): void {
  upsertFeed.run(target.guildId, target.feed, target.channelId, target.preset, target.scope, target.clanId);
}

export function removeFeed(guildId: string, feed: FeedKey, channelId: string | null): number {
  return Number(deleteFeed.run(guildId, feed, channelId).changes);
}

export function removeChannelFeeds(channelId: string): void {
  deleteChannelFeeds.run(channelId);
}

export function guildRoles(guildId: string): Map<string, string> {
  const rows = selectRoles.all(guildId) as unknown as { key: string; roleId: string }[];
  return new Map(rows.map((row) => [row.key, row.roleId]));
}

export function saveRole(guildId: string, key: string, roleId: string): void {
  upsertRole.run(guildId, key, roleId);
}

export function removeRoles(guildId: string): void {
  deleteGuildRoles.run(guildId);
}

export function removeGuild(guildId: string): void {
  deleteGuildFeeds.run(guildId);
  deleteGuildRoles.run(guildId);
}

export function mainSetting<K extends keyof MainSettings>(key: K): MainSettings[K] | undefined {
  const row = selectMain.get(key) as { value: string } | undefined;
  return row ? (JSON.parse(row.value) as MainSettings[K]) : undefined;
}

export function saveMainSetting<K extends keyof MainSettings>(key: K, value: MainSettings[K]): void {
  upsertMain.run(key, JSON.stringify(value));
}
