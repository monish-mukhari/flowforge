# Workflow routing and recovery

Choose **Flow control** in the action picker. Each control is a step in the existing ordered builder. Existing internal actions retain their previous runtime contracts.

## Route a support request

1. Add **If**. Set Value to check to `{priority}`, Comparison to Equals and Compare with to `urgent`.
2. Add the Slack message for urgent requests.
3. Add **Else** followed by a Google Sheets action for ordinary requests.
4. Add **End / merge paths**, then any steps shared by both outcomes.

Use **Switch** followed immediately by **Case** for multiple exact text choices. Each case starts a path. A final **Else** is optional. Close the group with **End**. Cases must have unique fixed values. Blocks may nest. The publish check rejects unmatched boundaries. The join resumes the common sequence, without combining objects. Map a specific prior output by step number. Skipped steps have no output. Control steps also produce outputs and can change what `last` refers to.

**Filter** ends the entire run successfully on a false condition, including inside a branch. Greater than and Less than require finite numbers. The worker records excluded steps as skipped without claiming them. An individual step test evaluates its own configuration only.

## Schedule the next action

Place **Delay** before the action that should wait. Use minutes, hours or days, from one minute to 365 days. **Wait until** accepts an ISO timestamp with a time zone up to 365 days ahead. Past timestamps resume immediately. The worker saves the wake time on the next pending step and its queue entry in the same transaction. A final wait has no next action to schedule.

## Run and recover

Editors can use **Run now** on a published workflow. Enter a JSON object containing the fields the trigger normally supplies. Confirming executes the published actions with real connections. It does not poll a provider or advance a trigger checkpoint.

**Resume from failed step** creates a separate run using the saved snapshot. Successful prior outputs and all skipped states are retained. **Replay all steps** starts from the beginning. Check external systems first if a write timed out. Neither option can guarantee a provider did not already accept an uncertain write. The downloadable JSON log contains step states, timings, errors and attempt counts. Treat error messages as potentially sensitive.

The workflow page's **Data Store** section lets editors search by store or key and manage JSON values. A changed record must be refreshed before editing again. The existing 1,000-key limit applies across stores in the workflow.

The CSV export includes every record matching the active search, up to 64,000 characters. The three columns are namespace, key and value. Their cells each contain JSON, including quotes around strings. Use an exported file as the import format. Imports add new records only. Duplicate keys or a quota conflict cancel the entire batch.

## Loops and run controls

Use **For each** with a JSON array or a mapped list of up to 50 items. Add one to ten ordinary actions and close with **End**. Map `{item}`, `{item.sku}` or the zero-based `{itemIndex}`. An empty list skips the body. Keep AI and other flow controls outside the loop. Each item gets separate database steps, attempts and idempotency keys. A full replay starts with the original, unexpanded snapshot.

Place **Retry policy** immediately before an action to choose one to five total attempts. The worker still stops on uncertain writes. Use **Request approval** before a step that requires review. A workflow owner or administrator approves in the run inspector. Editors may cancel queued, delayed and waiting runs between actions. Cancellation leaves completed writes intact.

Compare adjacent versions on the workflow page. Restore opens an independent draft and leaves the published version in place. Recheck connections, trigger settings and mappings before publishing the restored draft.

See [Operations and builder](operations-and-builder.md) for error paths,
parallel child calls, joining results, sandboxed expressions, webhook replies,
step restart, workflow-specific permissions and retention.

## Deployment and checks

Run the normal database migration, Prisma generation and catalog seed before enabling the new worker and web build. Migration `20261215020000_skipped_steps` adds the step status `SKIPPED`. Migration `20261216000000_run_controls` adds approval and cancellation statuses and loop positions. Upgrade workers together to avoid mixing routing behavior.

Use a disposable migrated PostgreSQL database with no running consumers for integration checks. Set `FLOW_DB_TESTS=true` and run `npx vitest run apps/worker/src/flow.integration.test.ts apps/primary-backend/test/flow.integration.test.ts`. The Docker smoke job stops the worker and sweeper after smoke checks for this reason.
