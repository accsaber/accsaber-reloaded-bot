import type { ArBot } from "../client.js";
import interactionCreate from "./interaction-create.js";
import { messageReactionAdd, messageReactionRemove } from "./reaction-roles.js";
import { channelDelete, guildDelete } from "./guilds.js";
import { messageCreate, messageUpdate } from "./messages.js";
import ready from "./ready.js";
import { supporterRoleListener } from "./supporter-roles.js";

interface BotEvent {
  name: string;
  once?: boolean;
  execute: (...args: any[]) => void | Promise<void>;
}

const events: BotEvent[] = [
  ready,
  interactionCreate,
  messageReactionAdd,
  messageReactionRemove,
  supporterRoleListener,
  messageCreate,
  messageUpdate,
  guildDelete,
  channelDelete,
];

export function registerEvents(client: ArBot): void {
  for (const event of events) {
    if (event.once) {
      client.once(event.name, (...args: unknown[]) => event.execute(...args));
    } else {
      client.on(event.name, (...args: unknown[]) => event.execute(...args));
    }
  }
}
