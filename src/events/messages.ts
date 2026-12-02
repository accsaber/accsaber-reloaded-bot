import { Events, type Message, type PartialMessage } from "discord.js";
import type { ArBot } from "../client.js";

async function relay(message: Message, send: (client: ArBot) => Promise<unknown>): Promise<void> {
  const client = message.client as ArBot;
  if (!client.granted.readsMessages || message.author.bot || message.webhookId) return;
  try {
    await send(client);
  } catch (err) {
    console.error("[Relay] Could not relay a Discord message:", err);
    await message.react("⚠️").catch(() => undefined);
  }
}

export const messageCreate = {
  name: Events.MessageCreate,
  execute: (message: Message) =>
    relay(message, async (client) => {
      if (await client.chatRelay?.relayToSite(message)) return;
      await client.hubBridge?.relayToSite(message);
    }),
};

export const messageUpdate = {
  name: Events.MessageUpdate,
  async execute(before: Message | PartialMessage, after: Message | PartialMessage) {
    if (!after.editedTimestamp || before.editedTimestamp === after.editedTimestamp) return;
    const message = after.partial ? await after.fetch() : after;
    await relay(message, (client) => client.chatRelay?.editOnSite(message) ?? Promise.resolve());
  },
};
