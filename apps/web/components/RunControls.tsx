"use client";
import { useState } from "react";
import type { WorkflowRun } from "../lib/types";
import { api, getErrorMessage } from "../lib/api";

export function RunControls({
  run,
  zapId,
}: {
  run: WorkflowRun;
  zapId: string;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [stepId, setStepId] = useState("");
  if (
    ["SUCCEEDED", "FAILED", "DEAD_LETTER"].includes(run.status) &&
    run.steps.length
  ) {
    const choices = run.steps.filter((s) =>
      ["SUCCEEDED", "FAILED", "DEAD_LETTER"].includes(s.status),
    );
    return (
      <div className="my-3 flex flex-wrap gap-2">
        <select
          aria-label="Restart from step"
          className="max-w-full rounded border bg-surface p-2 text-sm"
          value={stepId}
          onChange={(e) => setStepId(e.target.value)}
        >
          <option value="">Choose a restart step</option>
          {choices.map((s) => (
            <option key={s.id} value={s.id}>
              {s.sortingOrder + 1}. {s.actionType}
            </option>
          ))}
        </select>
        <button
          className="button button-secondary text-sm"
          disabled={busy || !stepId}
          onClick={async () => {
            if (
              !window.confirm(
                "Run this step and all later actions again? This can repeat external writes.",
              )
            )
              return;
            setBusy(true);
            try {
              await api.post(
                "/api/v1/zap/" + zapId + "/runs/" + run.id + "/replay",
                { mode: "from", stepId },
              );
              setMessage("New run queued. Open Run history to track it.");
            } catch (e) {
              setMessage(getErrorMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          Run from step
        </button>
        <p role="status" className="text-sm">
          {message}
        </p>
      </div>
    );
  }
  if (!["QUEUED", "RUNNING", "WAITING_APPROVAL"].includes(run.status))
    return null;
  const gate =
    run.status === "WAITING_APPROVAL"
      ? run.steps.filter((s) => s.status === "SUCCEEDED").at(-1)
      : null;
  async function submit(action: "approve" | "cancel") {
    if (
      !window.confirm(
        action === "approve"
          ? "Approve this request and execute the remaining actions?"
          : "Cancel remaining actions? Completed writes will remain.",
      )
    )
      return;
    setBusy(true);
    setMessage("");
    try {
      await api.post("/api/v1/zap/" + zapId + "/runs/" + run.id + "/control", {
        action,
        stepId: gate?.id,
      });
      setMessage("Saved. Updating run...");
    } catch (e) {
      setMessage(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="my-3 flex flex-wrap items-center gap-3">
      {gate && (
        <>
          <p className="w-full break-words text-sm">
            Administrator approval required.{" "}
            {String(gate.output?.message ?? "")}
          </p>
          <button
            type="button"
            className="button button-primary"
            disabled={busy}
            onClick={() => submit("approve")}
          >
            Approve and continue
          </button>
        </>
      )}
      <button
        type="button"
        className="button button-secondary"
        disabled={busy || run.steps.some((s) => s.status === "RUNNING")}
        onClick={() => submit("cancel")}
      >
        Cancel run
      </button>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
