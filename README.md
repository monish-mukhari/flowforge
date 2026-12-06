# FlowForge

A small Zapier-style automation platform. A user creates a workflow with a webhook trigger and one or more Email or Solana actions. Webhook runs are persisted through a transactional outbox, published to Kafka, and executed by a stage-based worker.

## Start the complete stack

Docker and Docker Compose are the only prerequisites.

```bash
docker compose up --build
```

This single command starts PostgreSQL, applies Prisma migrations, seeds the available apps, starts Kafka, both APIs, the sweeper, worker, frontend, and a local email inbox.

Open:

- Web app: http://localhost:3000
- Captured development emails: http://localhost:8025
- Primary API health: http://localhost:3002/health
- Hooks API health: http://localhost:3001/health

The first image build can take a few minutes. Later starts reuse the images and named PostgreSQL volume.

```bash
docker compose down
```

To also remove local database data, explicitly run `docker compose down -v`.

## Configuration

The default configuration works for webhook and email workflows. Mailpit captures email locally, so no SMTP setup is required.

Local Compose explicitly runs the APIs in development mode and supplies an isolated local signing secret. For any non-local deployment, set `APP_ENV=production`, a random `JWT_PASSWORD` of at least 32 characters, the exact comma-separated `CORS_ORIGINS`, `APP_PUBLIC_URL`, database credentials, and SMTP settings. Production startup fails closed when the signing secret is absent.

To use the Solana action on devnet, copy `.env.example` to `.env`. Each account receives its own FlowForge devnet wallet; fund the displayed public address from a Solana devnet faucet. Wallet keys are encrypted at rest using `SOLANA_WALLET_ENCRYPTION_KEY` and are never sent to the browser. The default RPC is `https://api.devnet.solana.com`.

Browser API calls use the web app's own origin and are proxied at runtime to keep authentication cookies first-party. Set `BACKEND_INTERNAL_URL` to the backend address reachable by the running web server. Docker Compose sets it to `http://primary-backend:3002`; host-side development defaults to `http://localhost:3002`. Override `NEXT_PUBLIC_HOOKS_URL` before building when deploying remotely.

## Connector platform

### Multi-section step configuration

Slack, Google Sheets, and Gmail accounts can be connected directly from Setup in a
sign-in popup. The builder automatically selects the authorized account. Change
opens a searchable list of saved accounts; the account menu supports viewing
workflow usage, testing, reconnecting, and renaming owned connections. Shared
accounts remain manageable by their owners. Reconnect preserves the connection
ID and requires the original provider account, so existing workflows keep their
account references. Cancelled or failed authorization leaves the old account
unchanged. Popup completion uses authenticated, expiring server-side flow
results; provider credentials never pass through browser messages.

Configure loads Slack channels the app has joined and Google spreadsheet and
worksheet names. Lists support pagination and refresh. Custom IDs, ranges, and
template mappings remain available. Switching accounts clears account-specific
channel or spreadsheet selections. See the production runbook for required
OAuth scopes and provider APIs; older accounts need reconnecting for picker
permissions. Slack supports Send channel message; Sheets supports Append spreadsheet row.

### Gmail receiving triggers

Choose **Gmail** as the trigger app, then select an event and sign in with Google
in Setup. The searchable event menu supports New Attachment, New Conversation,
New Email, New Email Matching Search, New Label, New Labeled Conversation,
New Labeled Email, and New Starred Email. Configure loads labels from the selected
account and accepts Gmail search syntax. Labeled events require a label; matching
search requires a query. New Label goes directly from Setup to Test.

Test reads existing samples without running actions or advancing the published
cursor. Attachment records contain file metadata, not downloaded file contents.
Gmail receiving is separate from the Email action, which continues to send via SMTP.

For actions, choose **Gmail** and sign in with Google in Setup. Gmail supports
label changes, archiving, trash, drafts, replies, forwarding, sending, conversation
retrieval, email search, and attachment lookup. Configure loads labels and messages
from that account; message search accepts Gmail queries and searches the mailbox.
Replies target a selected message. Write events require reconnecting accounts
that previously granted only read access. Test shows the configured input and
requires confirmation before making a real change. **Email (SMTP)** uses a mail
server and has a separate mail icon; its Setup offers a shortcut to Gmail that
preserves the recipient, subject, and body while requiring Google account selection.

Publishing establishes a Gmail history/label baseline. The sweeper checks at least
60 seconds apart and drains paginated backlogs more quickly. Per-version database
checkpoints, expiring fenced leases, and atomic run/steps/outbox writes prevent
cursor advancement without durable runs. Message, thread, attachment, or label
identities deduplicate repeated observations within the published version. New
mail events accept mail received after publication and within the last hour;
newly labeled events can include older mail. Star events accept messages received
within two days. Current label/search membership is checked when polling: a label
added and removed before the poll may produce no run. Gmail history expiry stops
polling with a visible workflow error; republishing starts a fresh baseline and
does not automatically recover missed history.

Enable the **Gmail API**, configure `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, and
register `/api/v1/connections/oauth/gmail/callback` on the public app origin (for
local Compose: `http://localhost:3000/api/v1/connections/oauth/gmail/callback`).
Gmail uses a separate connection with `openid email gmail.readonly` and PKCE;
existing Sheets sign-ins do not grant inbox access. Add development test users to
the Google consent screen, and complete Google's verification requirements before
customer access. The API and sweeper need the same connection encryption key and
Google OAuth client configuration. Live Google consent must be completed by the user.

Choose an app or trigger first in a standalone picker with no section tabs.
After selection, the builder opens **Setup → Configure → Test**. Setup reviews
the selected app/event and account; Configure contains fields and mappings. Later tabs and Continue
buttons stay locked until preceding sections are complete. Webhooks use
**Setup → Test**, because there are no additional configuration fields.

| Step   | Setup                            | Configure                        | Live test           |
| ------ | -------------------------------- | -------------------------------- | ------------------- |
| Email  | Default SMTP or saved account    | Recipient, subject, message      | Send email          |
| HTTP   | Optional reusable authentication | Method, HTTPS URL, headers, body | Send request        |
| Slack  | Saved account                    | Channel ID, message              | Post message        |
| Sheets | Saved account                    | Spreadsheet, range, JSON row     | Append row          |
| Solana | Devnet wallet                    | Destination, amount              | Transfer devnet SOL |
| Jona   | Tier/model or BYOK connection    | Instructions, input              | Generate text       |

Webhooks by FlowForge provides a searchable event picker with Instant/Polling
badges and paired chevrons. Catch Hook parses JSON (or GET query parameters),
with optional dot-separated child keys. Arrays fan out into separate durable
runs, atomically, with a maximum of 50 objects per request. Catch Raw Hook exposes
`rawBody`, safe `headers`, `method`, and `query`; request bodies must be UTF-8.
GET, POST, and PUT are supported. HEAD does not trigger runs. Body size remains
256 KB by default. Authentication and signature headers are excluded from raw
records; webhook tokens and query strings are excluded from ingress logs.

Retrieve Poll performs bounded GET requests to public HTTPS JSON endpoints.
Configure the record Key, optional Deduplication Key, interval (10?86,400 seconds),
saved HTTP authentication, and header rows. Private/link-local addresses,
credential-bearing URLs, and redirects are rejected; DNS is validated and pinned
for the TLS request. Responses are limited to 256 KB, 50 records, and a 10-second
HTTP timeout. XML/XPath is not supported. Secrets belong in encrypted HTTP
connections, rather than header rows. Record identities deduplicate across polls
for each published version. Polling and scheduling use published trigger snapshots,
so draft edits do not alter running versions.

Trigger testing creates an expiring, isolated session without publishing or
executing actions. A trigger-only draft can be created before configuring actions,
but cannot be published until it has an action. Test webhook URLs last ten minutes.
The editor listens for real requests and offers captured records for mapping.
Polling tests fetch the actual endpoint once and show the selected records.
There are 30 trigger sessions per workflow owner per day; retries of the same
session request are idempotent. Capture retention is bounded to 100 records per
workflow, with expiry. Manual JSON samples remain an explicit alternative and do
not verify delivery. Schedule samples prepare mappings without waiting for a tick.

Changing app/account, fields, trigger samples, or earlier action settings
invalidates affected reviews and test outputs. Inspecting unchanged settings
preserves reviews. Each action must pass a live test or be explicitly marked
**Skip test** before editor publishing. Skips are visibly distinct from success.
Drafts do not require testing; section review state belongs to the editing session.

Live tests require side-effect confirmation and execute only the selected action
through the durable outbox/Kafka worker. Earlier actions are not rerun; their
current successful test outputs can be mapped into later tests. Input/output
are inspectable. Test runs use saved snapshots, are excluded from production
metrics/history, and cannot be replayed as normal runs. Tests have one attempt;
explicit retesting may repeat external changes after uncertain failures.

Editor Jona tests do not deduct FlowForge credits, following the pattern in
[Zapier's testing guide](https://help.zapier.com/hc/en-us/articles/18811411817741-Test-Classic-Zap-steps).
Provider quota/charges still apply. A transaction-locked rolling limit allows
30 editor tests per workflow owner per 24 hours. A new workflow saves its
configured prefix as a draft before testing; testing never publishes it.

### Jona — AI by FlowForge

Add **Jona** to a workflow, describe the task, and map selected trigger or step
fields into its input. The default is **Standard / Auto**: FlowForge supplies
the AI connection, so users do not need an API key. Use `{last.text}` in the next
Email/Slack step, or `{steps.0.text}` to reference a particular Jona step.

| Tier               | Credits per successful step | Auto model                                |
| ------------------ | --------------------------- | ----------------------------------------- |
| Standard           | 1                           | Gemini 3.1 Flash-Lite                     |
| Prime              | 3                           | Gemini 3.8 Flash                          |
| Pro                | 5                           | Gemini 3.1 Pro (preview)                  |
| Bring your own key | 1                           | Standard model for the connected provider |

Each account receives **100 starter credits once**. Credits belong to the
workflow owner, including workflows shared with an organization. PostgreSQL
reserves credits before execution with an account row lock and a unique
reservation per step. Retries reuse that reservation. Success settles the
charge in the same transaction as step completion. Final failures, including
exhausted worker leases, refund the reservation once. Replay creates a new run
and can incur new charges. The **Jona AI** page shows balance and recent usage.
There is no credit-purchase or subscription checkout in this release.

BYOK is optional. In the Jona configuration, select **Bring your own key** and
connect Google Gemini or OpenAI. Credentials use the existing AES-256-GCM
connection encryption; definitions store only the connection ID. Keys are never
returned by the API. Provider permissions are checked on workflow validation and
execution. Users pay their provider separately in BYOK mode, plus 1 FlowForge
credit for a successful step. Failed generations may still incur provider costs.

For managed usage, set `GEMINI_API_KEY` on the worker/root Compose `.env`.
`JONA_MANAGED_PROVIDERS=gemini` is the default. To enable managed OpenAI models,
fund the OpenAI API account, set `OPENAI_API_KEY`, and set
`JONA_MANAGED_PROVIDERS=gemini,openai` on both backend and worker. The catalog
only offers enabled managed providers. No automatic cross-provider fallback is
performed. OpenAI model options are GPT-4.1 mini, GPT-4.1, and GPT-5.4 for the
three tiers. BYOK can use either supported provider independently of the managed
provider setting.

`JONA_MANAGED_TIERS` controls which managed tiers have funded provider capacity.
The example configuration enables `standard,prime`, so managed Pro is shown
locked until provider capacity is configured. After enabling
provider billing/quota, include `pro` on both backend and worker. BYOK remains
available with the user's own funded provider account. Tier/model availability
does not guarantee provider uptime; temporary capacity errors use worker retries.

Published snapshots save the resolved provider, tier, model ID, token limit,
and optional connection ID. Explicit legacy provider/model configurations still
resolve to their correct tier. Stable provider model IDs may evolve; execution
outputs record the returned model version too. Input is capped at 12,000
characters, instructions at 4,000, and output defaults to 512 tokens (maximum
1,024). Five AI attempts are allowed per run. Jona inside loops is unsupported.
Gemini internal thought text is excluded. Incomplete and refused outputs do not
pass to downstream steps. Timeouts cancel requests locally but cannot guarantee
provider processing or billing stopped. Crashes may cause another billed provider
call, while FlowForge credits remain once per successful step.

Run `npm run migrate:deploy --workspace=@repo/db` and
`npm run seed --workspace=@repo/db`, then rebuild/restart the app. Docker Compose
runs migrations and seeds automatically. Never put provider keys in a
`NEXT_PUBLIC_` variable or workflow metadata.

`npm test` runs offline provider, schema, permission, and billing-contract checks.
For the real PostgreSQL concurrency/refund tests, use an isolated local database
with migrations applied and run `JONA_DB_TESTS=true` plus the Vitest test file
`packages/db/src/jona-credits.integration.test.ts`. The test creates temporary
users and deletes them afterward. `npm run ai:eval` makes five live Gemini calls
by default (`AI_EVAL_PROVIDER=openai` switches providers). Calls use quota and
may incur charges. This small evaluation covers classification, missing data,
and one embedded instruction case; it does not establish general model safety.

Open **Connections** in the dashboard to create reusable encrypted SMTP and HTTP connections or start Slack and Google OAuth. Connection secrets are AES-256-GCM encrypted at rest and are never included in API responses. Configure `CONNECTION_ENCRYPTION_KEY` with at least 32 random characters outside local development. Slack OAuth uses the v2 authorization flow; Google Sheets uses offline OAuth with PKCE. Configure shared provider client IDs and secrets in `.env` for one-click connections, or let a user supply credentials for their own OAuth app from the Connections page. Register callback URLs under `/api/v1/connections/oauth/{provider}/callback`.

The workflow builder exposes versioned Email, Solana, HTTP Request, Slack, and Google Sheets contracts. HTTP actions only permit HTTPS public endpoints, Email can use a reusable SMTP connection, Slack posts through `chat.postMessage`, and Google Sheets appends a row through the Sheets Values API.

## Accounts and sessions

Passwords are stored with Argon2id. Email verification is temporarily disabled by
default for demo deployments; set `REQUIRE_EMAIL_VERIFICATION=true` to send a
verification message and require it before login. Access sessions last 15 minutes
and are held in an HttpOnly cookie; a rotating refresh cookie keeps the session
active for seven days. Signing out and password resets revoke server-side sessions.

To test password recovery locally, request a reset from `/forgot-password`, open the resulting Mailpit message, and follow its one-hour link. Existing development users created by an older version can log in with their current password once; the password is upgraded to Argon2id immediately.

## Services

| Service           | Responsibility                                                                       |
| ----------------- | ------------------------------------------------------------------------------------ |
| `web`             | Next.js landing page, auth, dashboard, builder, and workflow detail UI               |
| `primary-backend` | Users, JWT auth, app catalog, and workflow CRUD API                                  |
| `hooks`           | Receives webhook payloads and atomically creates `ZapRun` + outbox rows              |
| `sweeper`         | Publishes pending outbox rows to the Kafka `zap-events` topic                        |
| `worker`          | Resolves webhook templates and executes versioned connector actions in sorting order |
| `postgres`        | Workflow configuration, run payloads, and transactional outbox                       |
| `kafka`           | Asynchronous workflow-stage delivery                                                 |
| `mailpit`         | Local SMTP server and browser inbox                                                  |

## Payload templates

Action inputs can reference webhook JSON with braces. For this payload:

```json
{
  "customer": { "name": "Ada", "email": "ada@example.com" },
  "payment": { "amount": "0.01" }
}
```

an Email recipient can be `{customer.email}`, and a message can contain `Hi {customer.name}`.

## Webhook security and idempotency

Each workflow receives an unguessable webhook token. The dashboard displays the complete URL; the former user-ID URL is no longer accepted. Clients may include an `Idempotency-Key` header (maximum 200 visible ASCII characters). Repeating a key for the same workflow returns success without creating another run, including requests that fan out into multiple records. JSON webhook and API bodies are limited to 256 KiB by default.

## Quality and operations

The Connections page and Runs page are the operational dashboards. Connections provides versioned connector contracts, encrypted credential management, OAuth start/callback, connection tests, and removal. Runs provides status, workflow-name,
run-ID, date, and ordering filters; success and latency metrics; persistent
dead-letter notifications; immutable-snapshot replay; and per-step attempt
details. Run payloads, inputs, and outputs are sanitized by the API before they
reach the browser, with credentials, passwords, secrets, tokens, cookies, and
authorization values replaced by `[REDACTED]`.

```bash
npm test
npm run check-types
npm run build
```

After the Compose stack is healthy, `npm run smoke` exercises account creation, email verification through Mailpit when required, cookie login, workflow creation, secure webhook ingestion, queue processing, email delivery, and logout. HTTP services return stable `{ error: { code, message }, requestId }` errors, propagate `X-Request-Id`, emit structured JSON logs, and redact credentials and webhook bodies.

## Production deployment

Phase 5 adds a production Compose overlay with automatic TLS, fail-closed secrets,
database-aware readiness probes, concurrency-safe OAuth token rotation, provider
revocation, and backup/restore tooling. Follow the
[production runbook](docs/production-runbook.md) for launch, rollback, monitoring,
provider approval, and live integration acceptance.

For signed GET hooks, compute `X-FlowForge-Signature` as `sha256=<HMAC-SHA256>`
over the exact raw query string after `?`, including the `session` parameter for
test URLs. POST and PUT signatures cover the original request body bytes.

## Contributing integrations

Integration code lives in `packages/connectors/src/providers`, grouped by provider
and service (for example, `google/gmail` and `google/sheets`). Start with
[CONTRIBUTING.md](CONTRIBUTING.md), the [architecture](docs/connector-architecture.md),
and the [connector development guide](docs/connector-development.md).
Use `npm run connector:create -- --provider acme --service crm --dry-run` to preview a new service scaffold.
