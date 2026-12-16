# Operations and builder guide

## Edit and test

Open a draft and switch to the freeform canvas to move cards or arrange them automatically. Drag empty canvas space to pan. Use the zoom buttons, Ctrl or Command with the mouse wheel, or a trackpad pinch to zoom. Fit view shows the whole workflow. The plus button follows the final node, and Shift + A appends an action and opens its editor. Clipboard notices disappear after four seconds and can be dismissed. Moving a card changes its position only. Use the ordered editor to change execution order. Check numbered mappings after moving a step.

In freeform mode, hover or focus a node to show its icon toolbar. On small screens the toolbar stays visible. Configure, test, enable or disable, copy, duplicate and delete actions from this toolbar. The grip moves a card. View mode and automatic layout use compact canvas controls.

Under **Step options**, rename or annotate a step, disable an ordinary action, or pin a test result for downstream tests. Pins live in the current tab. Changing an upstream pin invalidates downstream reviews. Configure the action and select any required connection before saving, even if disabled. The published version substitutes a placeholder for a disabled action to keep step numbers stable. Its original configuration remains in the draft. Restoring that published version cannot recover the omitted configuration.

Outside form fields, Ctrl or Command with Z undoes an action edit. Add Shift to redo. Escape closes the selection. Copy a selected action with Ctrl or Command and C, then paste with V in another draft. Paste appends a step. Choose the connection again. Configured values may contain sensitive data, so review them before copying. Undo history excludes the workflow name, trigger, published versions and external effects.

## Route, combine and reply

- Place **On error** directly after an ordinary action, then add recovery steps. Use **Else** for the success path and close with **End**. Failures enter recovery after allowed attempts. Uncertain writes still require inspection.
- Start each published child with **Allow parent** specifying the parent workflow ID. Use **Return to parent** for a result. Omitted results become null. In the parent, **Run child workflows** takes a JSON object and one to four comma-separated child IDs. They must belong to the same owner. Only one level is supported. The parent waits up to one hour and collects results in the requested order. Step tests preview inputs. Join combines arrays or objects.
- **JavaScript expression** evaluates a QuickJS expression such as `input.count + 1` on JSON input with an 8 MB memory limit and 100 ms execution budget. There is no filesystem or network interface.
- **Respond to webhook** exposes the configured JSON to a single-record webhook caller. Include only public fields. If a response is unavailable within eight seconds the caller can receive the usual accepted response while processing continues.
- Use the run inspector to restart from an eligible executed step. This creates a new run with earlier results and executes the remaining path again. Check for duplicate external writes first. See [routing and recovery](flow-control.md).

## Manage workflows

Open **Operations** as the workflow owner. Search the dashboard by folder or tag. The activity chart covers 14 days of non-test runs. Check the connection list for affected workflows before disconnecting or replacing an account.

- Set the minimum role for manual runs and replay to editor, administrator or owner. Approvals have their own permission checks.
- A daily cap counts non-test runs started since UTC midnight. Excess runs are cancelled before execution. They are not rescheduled automatically.
- Enable failure email per workflow after [configuring SMTP](connector-setup.md). The sweeper checks recent non-test failures and dead letters for verified owners within a 24-hour window. Delivery is best effort.
- Retention is opt-in for 1 to 3,650 days. It applies to existing history too. The sweeper clears expired terminal runs in batches of 100, removing steps, attempts, notifications, input metadata, test context, errors and run snapshots. Run identities, status, timing and deduplication keys remain. Purged runs cannot be replayed. Workflow versions, Data Store records, write receipts and backups have separate lifecycles.
- Grant a reader workflow access to a named Data Store under the same owner. Configure Get with the source workflow ID and store name. A grant permits reads only. Revoking it prevents future reads. Previously copied results may remain in logs and other workflows.
- To share a template, choose a teammate in the same organization by email and confirm. They receive a copy. Connection IDs and recognized credential fields are filtered. Review free text, sample values and URLs yourself before sharing.

Jona can use retrieved records from an earlier step and validate required JSON keys. The optional tool choices are local counting and numeric array summation. A memory key stores the previous answer in the workflow's `jona-memory` store. Use different keys for unrelated conversations. Live tests can update memory and incur model charges.

## Account access

In workspace security settings, confirm your password to link a Google identity. Google login requires a prior link. Review active sessions and revoke unfamiliar ones. MFA has been removed.

Read keys are displayed once, expire after 90 days and can be revoked. Send a key in the Authorization header over HTTPS. The endpoint lists up to 50 owned workflows per page, including IDs, names, status, tags, folder and run counts.

```sh
curl -H "Authorization: Bearer $FLOWFORGE_READ_KEY" \
  "$APP_PUBLIC_URL/api/v1/public/workflows?page=1"
```

## Deployment checks

1. Use Node.js 24 for the build and runtime. The bundled PDF reader requires iterator support missing in Node.js 20. Follow the [production runbook](production-runbook.md) for backups and release order.
2. Regenerate Prisma, deploy migrations through `20261217000000_remove_mfa` and refresh the catalog. The MFA removal migration deletes saved authenticator secrets. The operations migration adds account security, workflow policy, store grants, expiry and retention data. Upgrade API, hooks, worker, sweeper and web together.
3. Configure the [provider callbacks and mail settings](connector-setup.md). Test sign-in and a read action with a low-privilege account before enabling writes. Confirm that Google linking, password login, email alerts and connection renewal work on the deployed origin.
4. For automated checks use a separate migrated, seeded PostgreSQL database with consumers stopped. Set `FLOW_DB_TESTS`, `WORKFLOW_BUILDER_DB_TESTS`, `DATA_STORE_DB_TESTS` and `JONA_DB_TESTS` to `true` and run `npm run verify`. Maintenance tests run cleanup against that database. Never point them at production.
