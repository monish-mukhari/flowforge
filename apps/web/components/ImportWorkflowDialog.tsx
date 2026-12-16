"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, getErrorMessage } from "../lib/api";
import {
  MAX_WORKFLOW_IMPORT_BYTES,
  parseWorkflowImport,
  type WorkflowImport,
} from "../lib/workflow-import";
import { Icon } from "./Icon";

export function ImportWorkflowDialog({ onClose }: { onClose: () => void }) {
  const id = useId();
  const router = useRouter();
  const dialog = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const selection = useRef(0);
  const [workflow, setWorkflow] = useState<WorkflowImport | null>(null);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const activeSelection = selection;
    input.current?.focus();
    return () => {
      activeSelection.current++;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        aria-describedby={`${id}-description`}
        className="card max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto p-6 shadow-2xl"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !busy) {
            event.preventDefault();
            onClose();
          }
          if (event.key === "Tab") {
            const controls = Array.from(
              dialog.current?.querySelectorAll<HTMLElement>(
                "input:not(:disabled), button:not(:disabled)",
              ) ?? [],
            );
            const first = controls[0],
              last = controls[controls.length - 1];
            if (!controls.length) event.preventDefault();
            else if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first?.focus();
            }
          }
        }}
      >
        <h2 id={id} className="text-xl font-medium">
          Import workflow
        </h2>
        <p
          id={`${id}-description`}
          className="mt-2 text-sm leading-6 text-secondary"
        >
          Choose a FlowForge JSON export. Import creates a draft you can review
          before turning it on.
        </p>
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            if (!workflow || busy || reading) return;
            setBusy(true);
            setError("");
            try {
              const response = await api.post("/api/v1/zap/import", workflow);
              router.push(`/zap/create?edit=${response.data.zapId}`);
              onClose();
            } catch (caught) {
              setError(getErrorMessage(caught));
              setBusy(false);
            }
          }}
        >
          <label
            htmlFor={`${id}-file`}
            className="mt-5 block text-sm font-medium"
          >
            Workflow JSON file
          </label>
          <input
            ref={input}
            id={`${id}-file`}
            type="file"
            accept=".json,application/json"
            disabled={busy}
            className="mt-2 block w-full min-w-0 rounded border border-border-strong bg-surface p-2 text-sm text-secondary file:mr-3 file:rounded-sm file:border-0 file:bg-surface-strong file:px-3 file:py-1.5 file:text-sm file:text-foreground"
            onChange={async (event) => {
              const token = ++selection.current;
              const file = event.target.files?.[0];
              setWorkflow(null);
              setError("");
              setReading(false);
              if (!file) return;
              if (file.size > MAX_WORKFLOW_IMPORT_BYTES) {
                setError("Choose a JSON export smaller than 256 KB.");
                return;
              }
              setReading(true);
              try {
                const text = await file.text();
                if (selection.current !== token) return;
                setWorkflow(parseWorkflowImport(text));
              } catch (caught) {
                if (selection.current === token)
                  setError(
                    caught instanceof Error
                      ? caught.message
                      : "Could not read this file. Choose it again.",
                  );
              } finally {
                if (selection.current === token) setReading(false);
              }
            }}
          />
          <p className="mt-2 text-xs text-subtle">JSON files up to 256 KB.</p>
          {reading && (
            <p role="status" className="mt-4 text-sm text-secondary">
              Reading workflow…
            </p>
          )}
          {workflow && (
            <div className="mt-4 flex min-w-0 items-center gap-3 rounded border border-border bg-surface-muted p-3">
              <Icon name="workflow" className="text-accent-ink" />
              <div className="min-w-0">
                <p className="break-words text-sm font-medium">
                  {workflow.workflow.name}
                </p>
                <p className="mt-1 text-xs text-secondary">
                  {workflow.workflow.actions.length}{" "}
                  {workflow.workflow.actions.length === 1
                    ? "action"
                    : "actions"}{" "}
                  · Imports as a draft
                </p>
              </div>
            </div>
          )}
          {error && (
            <p role="alert" className="mt-4 text-sm text-danger">
              {error}
            </p>
          )}
          <div className="mt-6 flex justify-end gap-3">
            <button
              type="button"
              className="button button-secondary"
              disabled={busy}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="button button-primary min-w-24"
              disabled={!workflow || reading || busy}
            >
              {busy ? "Importing…" : "Import"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
