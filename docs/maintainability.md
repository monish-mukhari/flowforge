# Maintaining FlowForge

Start by identifying the contract a change affects. For example, changing how
an issue number is displayed belongs in the editor. Changing how it is stored
also affects published workflows, replay and provider execution.

## Where to start

| Change | Entry point | Regression check |
| --- | --- | --- |
| Builder validation or save payload | `apps/web/app/zap/create/draft.ts` | `draft.test.ts` and `apps/web/lib/step-wizard.test.ts` |
| Editor loading, autosave or sample data | `editor-data.ts`, `useDraftAutosave.ts` and `reviews.ts` in `apps/web/app/zap/create/` | Check overlapping saves and run `reviews.test.ts` after changing mappings. |
| User authentication and account settings | `apps/primary-backend/src/router/accounts/` | `account-settings.test.ts`, `auth.test.ts` and `api.test.ts` |
| Provider sign-in and reconnect | `apps/primary-backend/src/router/connections/` | `inline-connections.test.ts` covers OAuth state, scope handling and account identity. |
| Workflow permissions | `apps/primary-backend/src/router/workflows/access.ts` | `apps/primary-backend/test/workflow-list-actions.test.ts` |
| Workflow HTTP endpoints | `apps/primary-backend/src/router/workflows/` | Exercise the mounted router with Supertest. Keep static paths ahead of `/:zapId` in `zap.ts`. |
| Webhook and poller run creation | `packages/db/src/queued-steps.ts` | `queued-steps.test.ts` and `apps/hooks/src/webhook.test.ts` |
| Step behavior, loops or conditions | `apps/worker/src/dispatch-action.ts` | `dispatch-action.test.ts` with an in-memory executor |
| Worker claims, heartbeats and completion | `apps/worker/src/step-lifecycle.ts` | `step-lifecycle.test.ts` uses a fake clock and injected operations. |
| Connector events and versions | [Connector development](connector-development.md) | `packages/connectors/src/registry.test.ts` plus provider fixtures |

## Applying SOLID in review

1. **Single responsibility.** Keep the page responsible for coordinating editor state. Keep serialization and validation callable without React. Workflow route modules own their HTTP endpoints. Share the access check when multiple routes need the same authorization decision.
2. **Open/closed.** Register ordinary integrations through the catalog and runtime registries. A new adapter should be testable without a provider branch in the worker. A new execution primitive such as a loop can require worker changes.
3. **Liskov substitution.** Every adapter must honor its saved version, input contract and output shape. Test old fixtures alongside the new version. A lookup for an unsupported version must fail explicitly. Keep read failures distinct from writes with an unknown outcome.
4. **Interface segregation.** Use the smallest context in `packages/connectors/src/host-types.ts` that supplies the required operations. An HTTP adapter needs credentials. Only an email adapter needs the mail sender. These types describe compile-time dependencies and do not sandbox provider code.
5. **Dependency inversion.** Pass external operations into logic that decides when to use them. For example, `dispatchAction` accepts an executor so tests can verify order, identity and cancellation without opening a database or Kafka connection.

## Keep retries and saved data compatible

- A webhook uses the new run ID for step keys. A poller uses the stable event key. Keep both strategies when changing `queuedSteps`. Create the steps and first outbox entry in the same transaction as the run. Preserve the poller's transaction around its cursor update.
- Replay can carry per-step retry limits. Check those limits before sharing code between replay and new runs.
- Keep lease renewal scoped to the worker and attempt that claimed the step. The action's continue policy applies to execution errors. A failed database commit must propagate to the queue consumer before it acknowledges the message.
- An editor save response belongs to the revision that initiated it. When testing autosave, edit the same draft twice and delay the first response. Confirm that the second revision stays dirty until its own save succeeds.
- When moving a route, preserve the HTTP method, path, middleware order, required role and response shape. Test both an allowed role and a denied role.

## Local checks

Run `npx vitest run test/architecture.test.ts packages/connectors/src/registry.test.ts`
for quick feedback. The tests inspect workspace dependencies, imports across
workspace boundaries, database dependencies in shared logic, connector versions
and the browser bundle. They run under `npm test` in CI. Declare direct
dependencies in the workspace that imports them and update the root lockfile.
Run `npm run verify` before submitting. Report skipped suites in the pull request.

## Design references

n8n's [workflow controller](https://github.com/n8n-io/n8n/blob/master/packages/cli/src/workflows/workflows.controller.ts)
delegates lookup to a [workflow finder](https://github.com/n8n-io/n8n/blob/master/packages/cli/src/workflows/workflow-finder.service.ts).
Its [Slack node](https://github.com/n8n-io/n8n/blob/master/packages/nodes-base/nodes/Slack/Slack.node.ts)
maps published versions to implementations. FlowForge uses functions and typed
registries for these responsibilities.
