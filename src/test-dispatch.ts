import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DiscordAPIError, RESTJSONErrorCodes, type Client } from "discord.js";

process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), "arbot-")), "test.db");

async function run(): Promise<void> {
  const db = await import("./db.js");
  const { dispatch } = await import("./services/feed.js");
  const { NORMAL_UP, QUIET_UP, EVERYTHING } = await import("./presets.js");

  const main = db.mainSetting("guildId");
  assert.ok(main, "the main server is seeded");
  assert.equal(db.guildFeeds(main).length, db.FEEDS.length, "main has every feed");
  assert.equal(db.guildRoles(main).size, 17, "main has 16 tier roles and the player role");
  assert.equal(db.mainSetting("reactionRoles")?.roles.length, 8);

  const target = (guildId: string, channelId: string, preset: string, scope: string, clanId: string | null = null) =>
    db.saveFeed({ guildId, feed: "crate", channelId, preset, scope, clanId } as never);
  db.removeFeed(main, "crate", null);
  target("quiet-all", "c-quiet", "quiet", "everyone");
  target("normal-all", "c-normal", "normal", "everyone");
  target("clan-a", "c-clan-a", "everything", "clan", "clan-a");
  target("clan-b", "c-clan-b", "everything", "clan", "clan-b");
  target("gone", "c-gone", "normal", "everyone");

  let builds = 0;
  const sent: string[] = [];
  const client = {
    channels: {
      fetch: async (id: string) => {
        if (id === "c-gone") {
          throw new DiscordAPIError(
            { code: RESTJSONErrorCodes.UnknownChannel, message: "Unknown Channel" },
            RESTJSONErrorCodes.UnknownChannel,
            404,
            "GET",
            "",
            {}
          );
        }
        return { isSendable: () => true, send: async () => void sent.push(id) };
      },
    },
  } as unknown as Client;

  const post = async (presets: readonly string[], clanIds: string[]) => {
    sent.length = 0;
    await dispatch(client, {
      feed: "crate",
      presets: presets as never,
      clanIds,
      build: async () => {
        builds++;
        return { content: "card" };
      },
    });
    return [...sent].sort();
  };

  assert.deepEqual(await post(QUIET_UP, ["clan-a"]), ["c-clan-a", "c-normal", "c-quiet"]);
  assert.equal(builds, 1, "the card is built once for every channel");
  assert.equal(db.guildFeeds("gone").length, 0, "a deleted channel turns its feed off");

  assert.deepEqual(await post(NORMAL_UP, ["clan-b"]), ["c-clan-b", "c-normal"]);
  assert.deepEqual(await post(EVERYTHING, ["clan-b"]), ["c-clan-b"]);

  builds = 0;
  assert.deepEqual(await post(EVERYTHING, ["clan-c"]), []);
  assert.equal(builds, 0, "nothing is rendered when no server wants the card");

  target("quiet-all", "c-quiet-2", "everything", "clan", "clan-b");
  assert.deepEqual(await post(QUIET_UP, ["clan-b"]), ["c-clan-b", "c-normal", "c-quiet", "c-quiet-2"]);
  assert.deepEqual(await post(EVERYTHING, ["clan-b"]), ["c-clan-b", "c-quiet-2"]);
  assert.equal(db.removeFeed("quiet-all", "crate", "c-quiet-2"), 1, "one channel is turned off on its own");
  assert.equal(db.guildFeeds("quiet-all").length, 1);

  db.removeGuild("clan-a");
  assert.equal(db.guildFeeds("clan-a").length, 0);
  console.log("dispatch checks passed");
}

run();
