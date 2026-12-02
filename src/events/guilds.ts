import { Events, type DMChannel, type Guild, type NonThreadGuildBasedChannel } from "discord.js";
import type { ArBot } from "../client.js";
import { removeChannelFeeds, removeGuild } from "../db.js";

async function stopRelays(client: ArBot, channelIds: Iterable<string>): Promise<void> {
  const relay = client.chatRelay;
  if (!relay) return;
  for (const channelId of relay.channelsIn(channelIds)) {
    await relay.remove(channelId).catch((err) => {
      console.error(`[ChatRelay] Could not stop the relay for ${channelId}:`, err);
    });
  }
}

export const guildDelete = {
  name: Events.GuildDelete,
  async execute(guild: Guild) {
    if (!guild.available) return;
    removeGuild(guild.id);
    await stopRelays(guild.client as ArBot, guild.channels.cache.keys());
    console.log(`[Guilds] Removed from ${guild.id}, its settings are deleted`);
  },
};

export const channelDelete = {
  name: Events.ChannelDelete,
  async execute(channel: DMChannel | NonThreadGuildBasedChannel) {
    removeChannelFeeds(channel.id);
    await stopRelays(channel.client as ArBot, [channel.id]);
  },
};
