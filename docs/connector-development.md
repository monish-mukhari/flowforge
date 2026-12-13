# Adding an integration

Start with an existing service such as `providers/google/gmail` or
`providers/slack`. Put related services under one provider, for example
`providers/google/calendar`. Preserve stable service IDs even if their display
names change.

## Scaffold a service

```bash
npm run connector:create -- --provider acme --service crm --name "Acme CRM" --dry-run
npm run connector:create -- --provider acme --service crm --name "Acme CRM"
```

The generator refuses to overwrite existing files. It creates an action
description, browser-safe definition, host execution stub, and service README.
It does not register or execute the unfinished integration. Implement the stub,
provide fixtures, and choose the appropriate authentication strategy first.

## Definition and fields

`definition.ts` implements `ConnectorDefinition` from `@repo/connectors/types`.
Include the stable `key`, provider group, version, name, branding, authentication,
and Zod configuration schema. `actions.ts` describes each event's stable `value`,
label, fields, required scopes, read/write behavior, and test effect.

Use `eventSchema` and service-local validation hooks for event-based configuration.
Pass `false` as its fourth argument for actions that do not require a saved
connection. Set `defaultActionEvent` only when a missing event has an existing
compatibility meaning. Do not add a default that silently picks an event for a new
user. Versioned snapshots must continue to validate and execute.

Declare account-dependent values in `accountFields` and field relationships in
`dependencies`. This clears stale message/channel/worksheet choices when the
account or parent resource changes. Declare `icon.src` for a provider asset or
`icon.name` for an existing UI icon. Icons are owned by their respective providers;
check their usage terms when adding assets.

## Execution and registration

1. Add the definition import and entry to `packages/connectors/src/catalog.ts`.
2. For OAuth actions, implement `ConnectorRuntime` and register it in `/runtime.ts`.
   The host checks account access and required scopes before passing a token,
   rendered metadata, idempotency key, and cancellation signal to the adapter.
3. For host-backed/no-auth actions, implement `HostActionRuntime` and register it
   in `/host-runtime.ts`. Resolve credentials through the supplied capability;
   do not import Prisma or decrypt credentials inside the provider.
4. For resource pickers, implement the runtime's `options(token, query)` method.
   Validate dependencies, bound responses, propagate cursors, and reject unsupported
   resources. Resource names are extensible; the selected service decides which
   names it supports. `ProviderApi` accepts `{key, baseUrl, requiresOk?}` for a new
   API, so a new endpoint does not need a transport switch.
5. Run `npm run seed --workspace=@repo/db` against the intended local database to
   populate the catalog's foreign-key-backed discovery rows. Compose does this
   automatically during startup.

Keep every supported executor in `versions`, for example `{1: executeV1,
2: executeV2}`. Set the definition's version to the current version only after
adding the new runtime. Never reinterpret a published version in place.

## Token and webhook connections

Follow `providers/github` for a personal token or `providers/discord` for a
webhook. Keep event descriptions in `actions.ts`, credential instructions and
input validation in `definition.ts`, and API calls and response mapping in
`execute.ts`. Use `tokenDefinition` and `tokenRuntime` from `shared/`.

Register the definition in `token-connections.ts` and the runtime in
`token-runtimes.ts`. The catalog and host registry already include these lists.
Only the server should import the runtime. Handle the `test` operation with a
read-only request. Mark read-only events in the action list so a failed read
can be distinguished from a write whose outcome is unknown.

## OAuth credentials

Add service settings to `credentials.ts`; related Google services reuse
`providers/google/oauth.ts`. OAuth state, PKCE, callbacks, account matching,
encryption, and refresh locking remain host responsibilities. New OAuth families
must provide their exchange/refresh/account-test strategy and host environment
configuration; do not route an unknown provider through Google's strategy.

Request only the required scopes. Use event scopes for actions and keep read-only
accounts distinct from accounts allowed to send/modify data. Handle reconnects
without replacing connection IDs used by published workflows. Register the exact
callback URL in the provider console and document required APIs/test users.

## Triggers

Add `trigger.events` and a configuration schema to the definition. Put preview,
baseline, and delta API logic beside the provider's client. Add an authorized
preview and baseline adapter to the workflow API. For polling, add a coordinator
under `apps/sweeper/src/connectors/<provider>/<service>` and register it in the
sweeper's `connectors/registry.ts`.

Use the existing Gmail and Sheets coordinators as reference for expiring fenced
leases, active-version checks, identity deduplication, bounded backlogs, atomic
run/step/outbox writes, and checkpoint advancement. Tests must prove a failed
transaction cannot advance the cursor or acknowledge an external side effect.

## Editor extensions

Standard event fields use the generic form. For a specialized control, add a
component under `apps/web/connectors/<provider>/<service>`, register it in
`apps/web/connectors/fields/registry.ts`, and use its `widget` key in field metadata.
Service forms should not import server runtimes. Shared UI controls remain under
`apps/web/components`.

## Validation

Run `npm run check-types`, `npm test`, and `npm run build`. Add mocked-provider
tests for request payloads, permissions, error normalization, pagination, response
limits, and saved-version compatibility. Use integration fixtures without live
credentials. Confirm that the catalog still bundles for browsers; the registry
tests also demonstrate adding a synthetic service without editing engine logic.

Test side-effecting actions manually only with an account and destination you
control. Editor action tests perform real writes after confirmation; trigger
previews must not run actions or advance published checkpoints.
