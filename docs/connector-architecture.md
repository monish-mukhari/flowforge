# Connector architecture

FlowForge separates integration behavior from application orchestration. Its
organization takes inspiration from n8n's provider/service folders, shared node
contracts, and explicit node versions. It does not embed n8n's execution engine
or copy its graph format.

References inspected:

- [n8n Gmail versioned node](https://github.com/n8n-io/n8n/blob/master/packages/nodes-base/nodes/Google/Gmail/Gmail.node.ts)
- [n8n Google Sheets versioned node](https://github.com/n8n-io/n8n/blob/master/packages/nodes-base/nodes/Google/Sheet/GoogleSheets.node.ts)
- [n8n node base-file reference](https://docs.n8n.io/connect/create-nodes/build-your-node/reference/base-files.md)

## Integration ownership

```text
packages/connectors/src/
  catalog.ts                 browser-safe definition registry
  runtime.ts                 OAuth action and option-loader registry
  host-runtime.ts            action adapters using host-owned resources
  types.ts                   definitions, events, fields, validation hooks
  credentials.ts             credential service registration
  shared/                    transport, schemas, validation, option contracts
  builtins/                  webhook, schedule, polling, engine primitives
  providers/
    google/
      oauth.ts               shared Google OAuth endpoints and scope policies
      gmail/
        definition.ts        stable ID, version, branding, account dependencies
        actions.ts           event and field descriptions
        validation.ts        Gmail-specific validation and legacy reply support
        execute.ts           Gmail action implementation
        client.ts            Gmail transport, previews, and polling delta
        options.ts           label/message/conversation selection
        runtime.ts           versioned action and option bindings
        trigger-definition.ts
      sheets/
        definition.ts, actions.ts, validation.ts, execute.ts
        options.ts, runtime.ts, trigger.ts, trigger-definition.ts
    slack/
      definition.ts, actions.ts, validation.ts, execute.ts, options.ts, runtime.ts
    jona/                    definition, editor validation, execution adapter
    smtp/                    definition, editor validation, execution adapter
    http/                    definition, editor validation, execution adapter
    solana/                  definition, editor validation, execution adapter
```

Google services share their provider folder but retain separate account IDs,
permissions, callback paths, actions, and trigger contracts. Jona's model clients
remain in `packages/ai`; its workflow adapter belongs in `providers/jona`.

## Dependencies and entry points

The browser and API use `@repo/connectors/catalog` and `/triggers`. These import
metadata and validation only. They must not import `/runtime`, `/host-runtime`,
API clients, Node transports, credentials from the database, or worker code.
A browser-bundle test enforces this boundary.

Server hosts use `/runtime` for OAuth-backed execution and resource loading, or
`/host-runtime` for Jona, SMTP, HTTP, and Solana. The latter receives narrow host
capabilities for authorized credential resolution, mail transport, and wallet
access. Connector code has no dependency on `@repo/db`, `@repo/workflow`, Express,
React, or an application directory.

`packages/db` owns credential encryption and transaction-locked OAuth refresh.
The API still owns authorization, OAuth state/PKCE, connection sharing, publishing,
test quotas, and error-to-HTTP translation. The worker still owns durable claims,
execution state, retries, billing, and cancellation. Provider adapters own the
requests and response validation.

## Registration and compatibility

Definitions and runtimes have explicit registration points, with duplicate checks
and version lookup. A saved `connectorVersion` selects that runtime; an unknown
version fails instead of silently running the newest implementation. Adding a
service does not require another branch in the worker execution engine.

Database seed data derives from the catalog. Provider-specific editor widgets use
an explicit widget registry and metadata keys. Ordinary text/select/resource
fields use the generic editor.

The old `@repo/workflow/action-events`, `/provider-actions`, `/gmail`,
`/gmail-contract`, `/sheets-contract`, and `/sheets-trigger` imports remain thin
compatibility exports. Existing keys (`ai`, `email`, `gmail`, `google-sheets`,
`slack`, and `solana`), event IDs, callback URLs, and snapshot payloads remain
unchanged. Missing legacy Slack/Sheets events retain their former defaults.

## Trigger persistence

Provider polling clients and configuration schemas live under their service.
The sweeper selects a registered host poller rather than branching on provider
names. Poller coordinators remain under `apps/sweeper/src/connectors` because they
own database leases, workflow-version checks, durable runs, and transactional
outbox writes.

Gmail retains its existing Gmail state table; Sheets retains its existing connector
state table. This refactor deliberately does not migrate cursors or reset published
workflows. A new polling integration needs a registered coordinator, preview and
publication-baseline wiring, and durable checkpoint tests. Registration alone does
not create polling persistence.

## Scope

This is a statically registered integration SDK for this repository. It does not
download arbitrary third-party code, provide npm plugin loading, or reproduce
n8n's workflow graph engine. New OAuth families need an explicit credential
strategy and host configuration. Provider-specific forms can still be added when
a declarative field is insufficient. These extension points keep uncommon behavior
visible and testable.
