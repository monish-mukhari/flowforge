<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/flowforge-logo-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/flowforge-logo-light.png">
    <img src="docs/assets/flowforge-logo-light.png" alt="FlowForge" width="360">
  </picture>
</h1>

<p align="center"><strong>Self-hosted workflow automation for connected apps, webhooks, and AI.</strong></p>

<p align="center">
  <a href="https://github.com/monish-mukhari/flowforge/actions/workflows/ci.yml"><img src="https://github.com/monish-mukhari/flowforge/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#features">Features</a> ·
  <a href="#development">Development</a> ·
  <a href="#deployment">Deployment</a>
</p>

FlowForge combines a visual workflow builder with a durable execution pipeline.
Connect a trigger to a sequence of actions, map data between steps, test the
configuration, and publish a version you can monitor through its run history.

The application is built with TypeScript, Next.js, Express, PostgreSQL, Prisma,
and Kafka. Docker Compose runs the complete stack locally and supports deployment
to a Linux VM with automatic HTTPS.

## Features

| Area | Capabilities |
| --- | --- |
| Workflow builder | Guided setup, configuration and testing, field mappings, ordered editing, draft saves and versioned publishing. |
| Freeform canvas | Pan, zoom, fit view, minimap, automatic layout, grip handles, an add button at the end of the workflow and per-node configure, test, enable/disable, copy, duplicate and delete controls. |
| Editing tools | Undo/redo, clipboard transfer, step names and notes, pinned test output, and restoring a published version into a new draft. |
| Triggers | Webhooks, recurring schedules, HTTP polling, Gmail events and Google Sheets events. |
| Integrations | Google Workspace, Microsoft apps, Notion, Slack, Discord, Telegram, GitHub, Linear, Todoist, business services, AI/vector services, PostgreSQL, MySQL, SMTP, HTTP and Solana devnet. See the [connection guide](docs/connector-setup.md). |
| Routing and execution | Conditions, switches, filters, loops, waits, approvals, retry policies, error paths, parallel child workflows, sandboxed JavaScript expressions and webhook responses. |
| Data Store and documents | Persistent workflow records, search, CSV import/export, expiry, explicit read sharing, PDF creation and text extraction, HTML/XML processing and text/data conversions. |
| Jona AI | Configured Gemini or OpenAI models, managed credits or personal keys, task prompts, structured outputs, retrieval context, optional memory and local count/sum tools. |
| AI workflow creation | Chat with Jona to create and revise an unpublished workflow, then configure accounts, review, test and publish it. |
| Workflow management | Activation checks, pause/resume, favorites, folders, tags, duplicate, JSON import/export, version comparison and filtered run history. |
| Templates and teams | Starter and private templates, template copies for teammates, role-based access, shared workflows and connections, publish approvals and audit events. |
| Account access | Password login, previously linked Google login, profile and password changes, session revocation, expiring read-only API keys and appearance preferences. |
| Operations | Step attempts, retries, leases, dead-letter notifications, cancellation, replay, selected-step restart, JSON logs, failure emails, retention, daily run limits, execution roles and activity reporting. |
| App discovery | Catalog app search, real provider artwork and a continuous landing-page logo strip with hover pause and reduced-motion support. |

OAuth-capable integrations use provider authorization after the administrator
configures the shared application credentials. Other services use encrypted
per-account API keys or database credentials. Provider permissions and live
operations must be verified for each deployment. Solana transfers use devnet.
Managed AI availability depends on the configured providers, tiers and capacity.

## Quick start

Install Git and Docker with Docker Compose v2, then run:

```sh
git clone https://github.com/monish-mukhari/flowforge.git
cd flowforge
docker compose up -d --build --wait
```

The first build can take a few minutes. Compose starts PostgreSQL, applies Prisma
migrations, seeds the connector catalog, and starts the application services,
Kafka, and Mailpit. Basic webhook and SMTP email workflows work with the local
defaults.

| Service                 | Local address                                                     |
| ----------------------- | ----------------------------------------------------------------- |
| Web application         | [localhost:3000](http://localhost:3000)                           |
| Development email inbox | [localhost:8025](http://localhost:8025)                           |
| Primary API health      | [localhost:3002/health](http://localhost:3002/health)             |
| Webhook API health      | [localhost:3001/health](http://localhost:3001/health)             |
| OpenAPI specification   | [localhost:3002/openapi.json](http://localhost:3002/openapi.json) |

To inspect startup or stop the stack:

```sh
docker compose logs -f
docker compose down
```

Stopping the stack preserves the PostgreSQL volume and its saved data.

### Create your first workflow

1. Open the app, create an account, and sign in. If email verification is enabled,
   use the verification message in Mailpit.
2. Select **Create → Create workflow**, choose a trigger, and add an action.
3. Complete the step configuration and review the available test results. Live
   action tests can send messages, write data, or perform other external changes.
4. Save a draft or publish the workflow. Incomplete workflows cannot be turned on.
5. Open **Run history** to inspect executions, attempts, errors, and replay options.

Action fields support mappings such as `{customer.email}`, `{steps.0.text}`, and
`{last.text}`. See the [workflow guide](docs/workflow-guide.md) for examples and
provider-specific testing behavior.

### Canvas and keyboard controls

Switch between the ordered editor and freeform canvas with the view icon. Drag
empty canvas space to pan and use the grip to move a card. Zoom buttons, Ctrl or
Command with the mouse wheel, trackpad pinch and Fit view control the viewport.
The plus button follows the final node. Hover or focus a node to show its action
toolbar. On small screens, the toolbar stays visible. The test icon opens the
existing test wizard.

| Shortcut | Action |
| --- | --- |
| Shift + A | Append a node and open its editor. |
| Ctrl/Command + C | Copy the selected action. |
| Ctrl/Command + V | Paste an action and select its connection again. |
| Ctrl/Command + Z | Undo an action edit. |
| Ctrl/Command + Shift + Z | Redo an action edit. |
| Escape | Close the selected step. |

Shortcuts leave text inputs and dropdown navigation available for normal editing.
See [operations and builder controls](docs/operations-and-builder.md) for the
scope of undo history, pinned data, execution controls and storage policies.

### Reuse and organize workflows

- **Favorites:** star a workflow and find it in your account's Favorites section.
- **Templates:** open a workflow's **⋮ → Create template**, provide its name and
  description, and manage it under **Templates → My templates**. Each use creates
  a separate draft with fresh webhook credentials. Select connections again
  before activating it.
- **Import/export:** export JSON from the workflow options menu and import it
  through **Create → Import workflow**. Import accepts FlowForge version 1 exports
  up to 256 KB and opens the result as a draft.

Templates are independent of their source workflows. Changing or deleting a source
does not change its saved templates; deleting a template does not delete workflows
created from it. See [template and import details](docs/workflow-guide.md#templates-and-imports)
for the configuration and credential rules.

## Configuration

Use [.env.example](.env.example) for local options and
[.env.production.example](.env.production.example) for deployment configuration.
The default local stack does not require an environment file.

| Purpose                       | Configuration                                                                                              |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Database and account security | `DATABASE_URL`, `JWT_PASSWORD`, `CONNECTION_ENCRYPTION_KEY`, `SOLANA_WALLET_ENCRYPTION_KEY`                |
| Public app and API proxy      | `APP_PUBLIC_URL`, `CORS_ORIGINS`, `BACKEND_INTERNAL_URL`, `NEXT_PUBLIC_HOOKS_URL`                          |
| Shared OAuth applications     | Provider-specific client IDs and secrets listed in the [connection guide](docs/connector-setup.md)                       |
| Email                         | `SMTP_ENDPOINT`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `EMAIL_FROM`, `ALERT_FROM`, `REQUIRE_EMAIL_VERIFICATION` |
| Jona AI                       | `GEMINI_API_KEY`, `OPENAI_API_KEY`, `JONA_MANAGED_PROVIDERS`, `JONA_MANAGED_TIERS`                         |
| Database and vector connectors | `POSTGRES_CONNECTOR_HOST`, `MYSQL_CONNECTOR_HOST`, `QDRANT_CLOUD_URL` |
| Store connectors | `SHOPIFY_SHOP`, `WOOCOMMERCE_STORE_URL` |
| Solana                        | `SOLANA_RPC_URL` and an account's funded devnet wallet                                                     |

For Docker Compose, `BACKEND_INTERNAL_URL` must be
`http://primary-backend:3002`. When running the web server directly on the host,
use `http://localhost:3002`. The local environment example contains the host-side
value; change it if you copy that file for Compose.

Browser API calls use the web application's own origin and are proxied to the
backend at runtime. `NEXT_PUBLIC_HOOKS_URL` is a build-time value and must match
the webhook address users can reach.

Register a callback for each enabled connector on the public app origin. The
[connection guide](docs/connector-setup.md) lists provider keys, additional
settings and the separate Google account-login redirect. Example connector paths
are

```text
/api/v1/connections/oauth/slack/callback
/api/v1/connections/oauth/google-sheets/callback
/api/v1/connections/oauth/gmail/callback
```

Keep provider keys server-side or in encrypted saved connections. Never put them
in `NEXT_PUBLIC_` variables. For provider APIs, scopes, consent requirements, and
production secret configuration, follow the [production runbook](docs/production-runbook.md).

## Development

Use Node.js 24 or newer and npm 10. Use Compose for the complete runtime; when
running database commands on the host, configure `DATABASE_URL` for your
development database. The default Compose database is available at
`localhost:5432` with the local credentials defined in [compose.yaml](compose.yaml).

```sh
npm ci
npm run generate --workspace=@repo/db
npm run verify
```

`verify` runs workspace type checks, the automated test suite, and production
builds. It does not perform live provider calls.

With the local Compose stack healthy, run the end-to-end smoke check:

```sh
npm run smoke
```

The smoke check exercises account creation, optional email verification, cookie
authentication, workflow creation, webhook ingestion, queued execution, SMTP
delivery through Mailpit, and logout. Database-backed credit tests and live AI
evaluations require explicit setup; see the [workflow guide](docs/workflow-guide.md#jona-ai-by-flowforge).

To preview a connector scaffold:

```sh
npm run connector:create -- --provider acme --service crm --dry-run
```

Read [CONTRIBUTING.md](CONTRIBUTING.md) and the
[connector development guide](docs/connector-development.md) before adding an integration.

## Deployment

The production Compose overlay adds Caddy for HTTPS and keeps internal service
ports private. Configure the VM, domain, SMTP provider, encryption keys, and OAuth
applications using the [production runbook](docs/production-runbook.md).

The GitHub Actions pipeline runs quality checks and a Docker smoke test for pushes
and pull requests. Once production SSH secrets are configured, a successful push
to `main` also triggers deployment:

1. CI connects to the VM and fast-forwards its checkout to the tested commit.
2. The deployment script creates and verifies a PostgreSQL backup when the bundled
   database is running.
3. Compose rebuilds the services and runs the migration service.
4. Prisma applies pending committed migrations and seeds the connector catalog.
5. Application services start after migration success, followed by readiness and
   public HTTPS checks.

Commit SQL migration folders together with schema changes in
[`packages/db/prisma`](packages/db/prisma). Deployment applies existing migration
files; it does not generate migrations from schema edits. A local commit or a VM
`git pull` alone does not apply database changes.

The automatic deployment script reads `.env` on the VM. Keep that file out of Git.
Follow the runbook for deployment secrets, manual releases, backup verification,
and rollback procedures.

## Documentation

- [Implementation status](docs/implementation-status.md) lists the available capabilities and rollout checks.
- [Operations and builder](docs/operations-and-builder.md) covers canvas controls, account access, the read API, quotas, alerts, retention and store sharing.
- [Connection setup](docs/connector-setup.md) lists provider credentials, OAuth callbacks and per-account connection requirements.
- [Routing and recovery](docs/flow-control.md) explains branches, loops, waits, approvals and run recovery.
- [Google Workspace actions](docs/google-workspace-actions.md) covers Calendar, Docs and Forms.
- [Document and data actions](docs/document-and-data-actions.md) explains document processing and Data Store setup and limits.
- [Workflow guide](docs/workflow-guide.md) covers the builder, connections, testing, Jona, templates, imports and webhooks.
- [Production runbook](docs/production-runbook.md) covers deployment, backups, monitoring and recovery.
- [Connector development](docs/connector-development.md) explains scaffolding, implementation, fixtures and registration.
- [Contributing](CONTRIBUTING.md) describes repository conventions and required checks.
