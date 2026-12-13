"use client";
import { actionEvent, connectorDefinition } from "@repo/connectors/catalog";
import { useEffect, useRef, useState } from "react";
import { api, getErrorMessage } from "../lib/api";
import type { WizardRecord } from "../lib/step-wizard";

export function ActionStepTest({
  actionId,
  metadata,
  sample,
  previousOutputs,
  runTest,
  complete,
  record,
  onFinish,
}: {
  actionId: string;
  metadata: Record<string, string>;
  sample: unknown;
  previousOutputs: Record<string, unknown>;
  runTest: () => Promise<{ workflowId: string; runId: string }>;
  complete: (
    outcome: "passed" | "skipped",
    output?: unknown,
    runId?: string,
  ) => void;
  record: WizardRecord;
  onFinish: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const local = connectorDefinition(actionId)?.provider === "builtin";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [output, setOutput] = useState<unknown>(record.output);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const effects: Record<string, string> = {
    email: "Sends a real email to the configured recipient.",
    slack: "Posts a real message in Slack.",
    "google-sheets": "Appends a real row to your spreadsheet.",
    http: "Sends a real HTTP request; the endpoint may create, update, or delete data.",
    solana: "Transfers real devnet SOL from your wallet.",
    ai: "Calls the selected AI model. No FlowForge credits are deducted for editor tests; provider quota and charges may still apply.",
  };
  async function test() {
    setBusy(true);
    setError("");
    setOutput(undefined);
    try {
      const ids = await runTest();
      for (let count = 0; count < 90; count++) {
        if (!active.current) return;
        const response = await api.get(
          `/api/v1/zap/${ids.workflowId}/test-step/${ids.runId}`,
        );
        const run = response.data.run;
        if (run.status === "SUCCEEDED") {
          if (active.current) {
            setOutput(run.steps[0]?.output);
            complete("passed", run.steps[0]?.output, ids.runId);
          }
          return;
        }
        if (["FAILED", "DEAD_LETTER"].includes(run.status))
          throw new Error(run.lastError || "Step test failed");
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      throw new Error(
        "The test may still be running. Retesting can repeat the action; wait before trying again.",
      );
    } catch (caught) {
      if (active.current)
        setError(
          caught instanceof Error && !("isAxiosError" in caught)
            ? caught.message
            : getErrorMessage(caught),
        );
    } finally {
      if (active.current) setBusy(false);
    }
  }
  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-base font-medium">Test this action</h3>
        <p className="mt-2 text-xs leading-5 text-secondary">
          Review Data in, then run this step. Previous actions will not run
          again.
        </p>
      </div>
      <details open className="rounded-lg border border-border p-3">
        <summary className="cursor-pointer text-xs font-medium">
          Data in
        </summary>
        <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs text-secondary">
          {JSON.stringify(
            {
              configuration: metadata,
              trigger: sample,
              previousStepOutputs: previousOutputs,
            },
            null,
            2,
          )}
        </pre>
      </details>
      <div
        className={
          local
            ? "rounded border border-border bg-surface-muted p-3 text-xs leading-5 text-secondary"
            : "rounded-lg border border-warning-border bg-warning-soft p-3 text-xs leading-5 text-warning"
        }
      >
        {actionEvent(actionId, metadata)?.effect ||
          effects[actionId] ||
          "Runs this action using your selected test data."}
      </div>
      {!local && (
        <label className="flex items-start gap-2 text-xs leading-5">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
            className="mt-1"
          />
          I understand this test performs the action above.
        </label>
      )}
      {record.outcome && (
        <button
          type="button"
          onClick={onFinish}
          disabled={busy}
          className="button button-primary w-full"
        >
          Continue
        </button>
      )}
      <button
        type="button"
        disabled={(!local && !confirmed) || busy}
        onClick={() => void test()}
        className="button button-primary w-full disabled:opacity-40"
      >
        {busy
          ? "Testing step…"
          : record.outcome === "passed"
            ? "Retest step"
            : "Test step"}
      </button>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-danger-border bg-danger-soft p-3 text-xs text-danger"
        >
          {error}
        </p>
      )}
      {output !== undefined && (
        <section className="rounded-lg border border-success-border bg-success-soft p-3">
          <h4 className="text-xs font-medium text-success">
            Test successful · Data out
          </h4>
          <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-all text-xs">
            {JSON.stringify(output, null, 2)}
          </pre>
        </section>
      )}
      {record.outcome === "skipped" && (
        <p className="text-xs text-secondary">
          Test skipped. This step has not been verified against the connected
          app.
        </p>
      )}
      {record.outcome !== "passed" && (
        <button
          type="button"
          disabled={busy}
          onClick={() => complete("skipped")}
          className="button button-secondary w-full disabled:opacity-40"
        >
          Skip test
        </button>
      )}
      <p className="text-xs text-subtle">
        {!local &&
          "Live tests run once, with no automatic action retries. Re-testing can repeat external changes. "}
        Maximum 30 editor tests per account per day.
      </p>
    </div>
  );
}
