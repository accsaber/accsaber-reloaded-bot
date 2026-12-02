import {
  ApplicationFlags,
  ApplicationFlagsBitField,
  Client,
  Collection,
  GatewayIntentBits,
  Partials,
  REST,
  Routes,
  type ChatInputCommandInteraction,
  type SlashCommandBuilder,
  type SlashCommandOptionsOnlyBuilder,
  type SlashCommandSubcommandsOnlyBuilder,
} from "discord.js";
import type { ChatRelay } from "./services/chat-relay.js";
import type { HubBridge } from "./services/hub-bridge.js";

export interface Command {
  data:
    | SlashCommandBuilder
    | SlashCommandOptionsOnlyBuilder
    | SlashCommandSubcommandsOnlyBuilder;
  mainOnly?: boolean;
  execute: (interaction: ChatInputCommandInteraction) => Promise<void>;
}

interface GrantedIntents {
  seesMembers: boolean;
  readsMessages: boolean;
}

export class ArBot extends Client {
  commands = new Collection<string, Command>();
  hubBridge?: HubBridge;
  chatRelay?: ChatRelay;

  constructor(readonly granted: GrantedIntents) {
    super({
      intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessageReactions,
        GatewayIntentBits.GuildMessages,
        ...(granted.seesMembers ? [GatewayIntentBits.GuildMembers] : []),
        ...(granted.readsMessages ? [GatewayIntentBits.MessageContent] : []),
      ],
      partials: [
        Partials.GuildMember,
        Partials.Message,
        Partials.Reaction,
        Partials.User,
      ],
    });
  }
}

export async function createClient(token: string): Promise<ArBot> {
  const application = (await new REST().setToken(token).get(Routes.currentApplication())) as {
    flags?: number;
  };
  const flags = new ApplicationFlagsBitField(application.flags ?? 0);
  const granted = {
    seesMembers: flags.any([
      ApplicationFlags.GatewayGuildMembers,
      ApplicationFlags.GatewayGuildMembersLimited,
    ]),
    readsMessages: flags.any([
      ApplicationFlags.GatewayMessageContent,
      ApplicationFlags.GatewayMessageContentLimited,
    ]),
  };
  console.log(`[Intents] Discord reports application flags ${flags.bitfield}`);
  if (!granted.seesMembers) console.log("[Intents] Server Members is not granted, supporter roles are off");
  if (!granted.readsMessages) {
    console.log("[Intents] Message Content is not granted, Discord messages are not relayed to AccSaber");
  }
  return new ArBot(granted);
}
