# App sign-in setup

These connectors support browser authorization from Connections and the workflow
account picker. Existing personal-token connections and published workflows
continue to work. GitHub, Linear, Todoist, Discord and Telegram now use the same
Connect flow as Gmail, Google Sheets and Slack.

For shared sign-in, register an OAuth app with each provider and configure the
matching pair in the host environment:

| Provider      | Environment variables                          | Callback path                                      |
| ------------- | ---------------------------------------------- | -------------------------------------------------- |
| GitHub        | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`     | `/api/v1/connections/oauth/github/callback`        |
| Linear        | `LINEAR_CLIENT_ID`, `LINEAR_CLIENT_SECRET`     | `/api/v1/connections/oauth/linear/callback`        |
| Todoist       | `TODOIST_CLIENT_ID`, `TODOIST_CLIENT_SECRET`   | `/api/v1/connections/oauth/todoist/callback`       |
| Discord       | `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`   | `/api/v1/connections/oauth/discord/callback`       |
| Telegram      | `TELEGRAM_CLIENT_ID`, `TELEGRAM_CLIENT_SECRET` | `/api/v1/connections/oauth/telegram/callback`      |
| Slack         | `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`       | `/api/v1/connections/oauth/slack/callback`         |
| Gmail         | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`     | `/api/v1/connections/oauth/gmail/callback`         |
| Google Sheets | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`     | `/api/v1/connections/oauth/google-sheets/callback` |
| Google Drive  | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`     | `/api/v1/connections/oauth/google-drive/callback`  |
| Notion        | `NOTION_CLIENT_ID`, `NOTION_CLIENT_SECRET`     | `/api/v1/connections/oauth/notion/callback`        |

Prefix the callback path with `APP_PUBLIC_URL` and register that exact URL in the
provider console. For example, if `APP_PUBLIC_URL` is
`https://flowforgeautomation.duckdns.org`, GitHub's callback is
`https://flowforgeautomation.duckdns.org/api/v1/connections/oauth/github/callback`.
Use a GitHub **OAuth App**, rather than a GitHub App installation.

Restart the API and workers after configuring credentials. Compose passes the
variables to those services. Connections then displays **Connect** and opens
the provider's consent screen. Without shared credentials, **Set up** allows
each user to supply their own OAuth app credentials, encrypted for that connection.

## Add credentials to an existing production server

The deployment reads `.env` inside the server checkout (`DEPLOY_PATH` in the
GitHub production environment). The local `.env` is ignored by Git and is not
uploaded by a push. Keep the existing server file and its database passwords,
encryption keys, Google/Slack settings and other production values.

SSH into the VM, enter that checkout, and edit its existing environment file:

```sh
cd /absolute/path/to/flowforge
umask 077
mkdir -p .project-local
chmod 700 .project-local
cp -p .env .project-local/.env.before-oauth
nano .env
```

Add or update these keys using the values from the local `.env`, keeping one
assignment per key:

```dotenv
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=
LINEAR_CLIENT_ID=
LINEAR_CLIENT_SECRET=
TODOIST_CLIENT_ID=
TODOIST_CLIENT_SECRET=
DISCORD_CLIENT_ID=
DISCORD_CLIENT_SECRET=
TELEGRAM_CLIENT_ID=
TELEGRAM_CLIENT_SECRET=
TELEGRAM_BOT_TOKEN=
```

The production `APP_PUBLIC_URL` must be `https://flowforgeautomation.duckdns.org`
for the callbacks above; do not copy the local `http://localhost:3000` setting.
Save in nano with Ctrl+O, Enter, then Ctrl+X. Protect the file and validate Compose
without printing the resolved secrets:

```sh
chmod 600 .env
docker compose --env-file .env -f compose.yaml -f compose.production.yaml config --quiet
```

A push to `main` triggers the configured CI deployment after quality and smoke
checks. It reads this server `.env` when recreating services. If that deployment
already completed before editing the file, apply the environment to the deployed
version with:

```sh
docker compose --env-file .env -f compose.yaml -f compose.production.yaml \
  up -d --no-deps --force-recreate primary-backend worker sweeper
docker compose --env-file .env -f compose.yaml -f compose.production.yaml ps
```

An ordinary `docker compose restart` does not apply updated environment values.
Open `/connections` on the live domain and test each provider after deployment.
Keep `.project-local/.env.before-oauth` private; remove the backup after the
configuration is verified.

## Provider setup

For Notion, create a public/OAuth integration in its developer portal and register
the callback above. Set its Read content, Insert content and Update content
capabilities, then configure the ID/secret pair on the API and worker. Users choose
**Connect Notion**, authorize in Notion and select the pages to share. The workspace
is saved in the same account picker as other OAuth apps. No manually pasted token
is required. Existing internal-token connections remain compatible. See
[document and data actions](document-and-data-actions.md#notion) for lifecycle details.

For Discord, register an application in the Discord Developer Portal and add the
callback to its OAuth2 redirects. Connect opens Discord's login and channel
authorization screen. The app requests `identify` and `webhook.incoming`; Discord
returns a webhook for the selected channel automatically. No webhook URL is
pasted into the normal Connect flow. The saved identity includes the user and
channel, so reconnect uses that same channel. Removing the connection attempts
to revoke OAuth access and delete the issued webhook. Legacy manually saved
webhooks still work and are not deleted remotely when their local connection is removed.

For Telegram, create the application bot with BotFather. In its **Login Widget**
settings, register the website origin and exact callback URL, and obtain the
client ID and secret. Keep the default **RS256** signing algorithm. Also configure
`TELEGRAM_BOT_TOKEN` once on the API server, using the token for that same bot.
This is the application's messaging credential, separate from the login client
secret. The personal app setup form accepts it too. After setup, Connect opens
Telegram login and asks for profile and direct-message access; users do not paste
their own tokens.

Telegram signatures, issuer, audience, expiry and flow nonce are verified before
an account is saved. Messages use the configured bot, not the user's personal
Telegram identity. Leave Chat ID blank to message the linked Telegram account.
A successful login is saved even if optional direct-message consent is absent.
Open the bot in Telegram and press Start, or grant messaging access, before sending
messages. The saved OAuth scopes reflect the provider response rather than assuming
messaging access was granted. For groups/channels, add the bot and supply the
target chat ID or @username.
Removing a saved Telegram account removes its local credentials without revoking
the shared bot. Telegram does not advertise a login revocation endpoint. Reconnect
after rotating the bot token, because saved connections contain an encrypted copy.

The API verifies one-time state and PKCE, retrieves the account identity, and
encrypts the resulting credentials. Expiring credentials refresh under a database
row lock; Linear, Todoist and Discord refresh tokens can rotate. Reconnecting an OAuth
account preserves its connection ID and requires the original provider identity.
Removing a connection attempts provider revocation where supported before deleting local credentials.

Permissions cover the current connector actions: GitHub requests `repo` for
repository issues, Linear requests `read` and `issues:create`, and Todoist requests
`data:read_write`. Provider organization policies can require additional approval.

Provider references: [GitHub OAuth](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps),
[Linear OAuth](https://linear.app/developers/oauth-2-0-authentication),
[Todoist API authorization](https://developer.todoist.com/api/v1/).
[Discord OAuth](https://github.com/discord/discord-api-docs/blob/main/developers/topics/oauth2.mdx),
[Telegram login](https://core.telegram.org/bots/telegram-login).
