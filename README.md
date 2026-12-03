# Arbot

Want AccSaber scores, milestones and your clan chat in your own Discord server? Arbot is the AccSaber bot and any server can add it, then pick its own feeds, roles and chat relays with slash commands.

## Adding it to your server

You need the Manage Server permission for all of this.

1. Invite Arbot and let it have View Channels, Send Messages, Attach Files, Manage Roles and Manage Webhooks.
2. Use `/setup feed` for every feed you want and pick the channel it posts in. You can put the same feed in more than one channel and give each channel its own preset and scope.
3. Use `/roles create` if you want level roles. It makes the 16 tier roles and if you already have a role with the right name it just uses that one.
4. Use `/relay clan` in a channel and your clan chat shows up there.

Nobody links their account through the bot. You sign in at https://accsaber.com with Discord and that's the link Arbot reads so it works in every server you're in.

## Commands

| Command | Who can use it | What it does |
|---------|----------------|--------------|
| `/get` | Everyone | Shows a player's profile card |
| `/update` | Everyone | Gives you the level role for the level you're at right now |
| `/setup feed` | Manage Server | Posts a feed in a channel with the preset and scope you pick |
| `/setup off` | Manage Server | Turns a feed off in one channel or in all of them if you don't pick one |
| `/setup show` | Manage Server | Shows every feed your server has on |
| `/roles create` | Manage Server | Makes the 16 level roles or uses the ones you already have |
| `/roles set` | Manage Server | Uses one of your own roles for a tier or for linked players |
| `/roles off` | Manage Server | Stops giving out roles but doesn't delete them from your server |
| `/roles show` | Manage Server | Shows your roles and which ones Arbot can't give |
| `/relay clan` | Manage Server and you're a commander or the founder of the clan | Shows your clan chat in the channel |
| `/relay campaign` | Manage Server and you own the campaign | Shows a campaign chat in the channel |
| `/relay stop` | Manage Server | Stops the relay in the channel |
| `/relay show` | Manage Server | Shows every relay your server has |

A relay goes both ways and if you edit a message in Discord the edit shows up on the site too. Deleting a message doesn't delete it on the other side.

If you only want commands in some channels, that's in Server Settings, Integrations, Arbot. Discord lets you pick it per command and per channel.

## Feeds, presets and scopes

There are six feeds (scores, milestones, missions, crates, campaigns and clans) and every channel you put a feed in gets its own preset and scope. So you can have scores on Quiet for everyone in one channel and on Everything for your clan in another.

A preset is how much a feed posts.

| Preset | What it posts |
|--------|---------------|
| Quiet | #1 on a map, getting into the top 10 or top 25, first-ever milestones, finished milestone sets, finished campaigns, mythic crate pulls, wars ending and seasons closing |
| Normal | All of Quiet plus AP thresholds, big scores, underdog plays, rank climbs up to top 300, 115 streaks, rare and diamond milestones, extreme missions, legendary crate pulls, campaign checkpoints, wars, alliances, rivalries and clan level ups |
| Everything | All of Normal plus every new best, milestone, mission and crate, new clans, guard breaks, finished clan missions and players joining or leaving a clan |

A scope is whose events you get.

| Scope | Who it covers |
|-------|---------------|
| Linked members of this server | Players whose linked Discord account is in your server. You get this one if you don't pick |
| My clan | The clan of whoever used the command |
| Everyone on AccSaber | The whole site |

You can't pick Everything for Everyone on AccSaber because that's every single event on the site in one channel. The clan feed doesn't have the members scope since a war isn't one player's event so it starts on Everyone.

The exact thresholds and message templates for each preset are in `src/presets.ts`.

## Roles

You don't have to use roles at all. If your server has none set up then `/update` just tells you so and nothing else changes.

Arbot's own role has to be above every role it gives out. If it isn't, `/roles show`, `/roles create`, `/roles set` and `/update` all tell you which roles are the problem.

## Hosting it yourself

You need Node 24 or newer because the database is the `node:sqlite` that's built into Node.

```
npm install
npm run dev
```

| Variable | What it's for |
|----------|---------------|
| `BOT_TOKEN` | The Discord bot token |
| `ACCSABER_CLIENT_ID`, `ACCSABER_CLIENT_SECRET` | Arbot's AccSaber application |
| `API_BASE_URL` | It's `https://api.accsaber.com/v1` if you leave it out |
| `DATABASE_PATH` | It's `data/arbot.db` if you leave it out |
| `WEBHOOK_URL` | The public https URL AccSaber sends webhooks to. If it's empty then the chat relay, the ranking hub bridge and notification DMs are all off |
| `WEBHOOK_PORT` | The port the bot listens on for those webhooks, 8787 if you leave it out |

In Docker you have to mount a volume at `/app/data` or every server loses its settings the next time you redeploy. `WEBHOOK_URL` also has to reach the container on `WEBHOOK_PORT`.

There's no deploy step for slash commands anymore, the bot registers them every time it starts.

The first start makes the database and adds the AccSaber server to it with the same channels and roles it had in the old `config.json`.

## Intents

Feeds, `/setup`, `/roles`, `/get` and `/update` don't need any privileged intent. Before it logs in, Arbot checks which intents Discord gave it and only asks for those.

| Intent | What uses it | If Arbot doesn't have it |
|--------|--------------|--------------------------|
| Server Members | Supporter roles in the AccSaber server | Supporter roles are off |
| Message Content | Sending Discord messages to the site, for the chat relay and the ranking hub | Site messages still show up in Discord but what you type in Discord doesn't get sent to the site |

## Only in the AccSaber server

Supporter roles, the reaction role message and the ranking hub forum are only a thing in the AccSaber server. `/assign`, `/supporters` and `/main` are registered there and nowhere else and `/main` is how you change their roles and channels.

The ranking hub forum gets one thread per map difficulty the first time someone comments on it on the site and comments go both ways after that. Arbot also posts in the thread when the map's status changes and when someone on the ranking team votes on it while it's in queue.

Arbot's AccSaber application needs the scopes `supporters.manage`, `maps.comments.bridge`, `notifications.relay` and `chats.relay`.

## Scripts

| Script | What it does |
|--------|--------------|
| `npm run dev` | Starts the bot from source |
| `npm run build` | Compiles to `dist/` |
| `npm start` | Starts the compiled bot |
| `npm test` | Checks the database seed and that one card gets sent to every channel that wants it |
