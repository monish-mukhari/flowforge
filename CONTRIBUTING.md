# Contributing to FlowForge

FlowForge is an npm-workspace monorepo. Use Node.js 24 or newer, npm, and Docker
Compose. Start the complete stack with `docker compose up -d --build`, then open
<http://localhost:3000>. Copy `.env.example` when configuring optional providers;
never commit credentials or real email samples.

## Where changes belong

Start with the [maintainability guide](docs/maintainability.md) for module
boundaries, examples of SOLID in this repo, and the checks that run in CI.

| Location                                                 | Responsibility                                                                              |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `packages/connectors/src/providers/<provider>/<service>` | Integration metadata, actions, validation, API calls, resource options, and trigger clients |
| `packages/connectors/src/builtins`                       | Webhook, schedule, and workflow primitive definitions                                       |
| `packages/connectors/src/catalog.ts`                     | Browser-safe definition registration and discovery                                          |
| `packages/connectors/src/runtime.ts`                     | OAuth action and option-loader registration                                                 |
| `packages/connectors/src/host-runtime.ts`                | Host actions, token adapters and workflow tools                                             |
| `packages/workflow`                                      | Provider-independent webhook/polling utilities and compatibility exports                    |
| `packages/db`                                            | Persistence, encrypted credentials, token refresh locks, and credits                        |
| `apps/primary-backend`                                   | Authentication, authorization, API routes, and workflow lifecycle                           |
| `apps/worker`                                            | Claims, retries, leases, billing coordination, and step execution                           |
| `apps/sweeper/src/connectors`                            | Durable trigger polling coordinators                                                        |
| `apps/web/connectors`                                    | Service-specific React forms and field widgets                                              |

Read [the connector development guide](docs/connector-development.md) before
adding an integration. It covers scaffolding, registration, credentials, triggers,
version compatibility, and fixtures. For the architectural rationale, see
[connector architecture](docs/connector-architecture.md).

## Before submitting

1. Keep connector keys, event IDs, configuration keys, and old runtime versions
   compatible with published workflows. Add a new version for breaking changes.
2. Add provider fixtures for meaningful behavior: permissions, pagination, provider
   errors, template mapping, output limits, and request payloads. Never send real
   email, Slack messages, payments, or other external writes from automated tests.
3. Run `npm run verify` for workspace type checks, tests and production builds.
4. For builder changes, inspect Setup → Configure → Test on desktop and mobile.
5. Describe the resulting behavior, compatibility implications, and validation in
   your pull request. Run database migrations only when the schema changes; adding
   a catalog entry normally requires seeding, not a new migration.

Do not commit generated builds, `.env` files, provider tokens, temporary review
scripts, or personal workflow data. Keep integration work separate from unrelated
UI changes. Database integration suites require a disposable database. The
`docker-smoke` job in [.github/workflows/ci.yml](.github/workflows/ci.yml)
shows how CI prepares it and enables the suites.
