import "dotenv/config";
import { createClient } from "./client.js";
import commands from "./commands/index.js";
import { requireEnv } from "./env.js";
import { registerEvents } from "./events/index.js";

async function main(): Promise<void> {
  const token = requireEnv("BOT_TOKEN");
  const client = await createClient(token);
  client.commands = commands;
  registerEvents(client);
  await client.login(token);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
