import { Collection } from "discord.js";
import type { Command } from "../client.js";
import assign from "./assign.js";
import get from "./get.js";
import main from "./main.js";
import relay from "./relay.js";
import roles from "./roles.js";
import setup from "./setup.js";
import supporters from "./supporters.js";
import update from "./update.js";

const commands = new Collection<string, Command>();

const all: Command[] = [assign, get, main, relay, roles, setup, supporters, update];

for (const command of all) {
  commands.set(command.data.name, command);
}

export default commands;
