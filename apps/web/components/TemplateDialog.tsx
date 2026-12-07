"use client";

import { useEffect, useId, useRef, useState } from "react";
import { getErrorMessage } from "../lib/api";

export function TemplateDialog({
  kind,
  name,
  description,
  onClose,
  onSubmit,
}: {
  kind: "create" | "edit" | "delete";
  name: string;
  description?: string | null;
  onClose: () => void;
  onSubmit: (details: {
    name: string;
    description: string | null;
  }) => Promise<void>;
}) {
  const id = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const [title, setTitle] = useState(name);
  const [summary, setSummary] = useState(description ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const deleting = kind === "delete";
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    if (deleting) cancel.current?.focus();
    else {
      input.current?.focus();
      input.current?.select();
    }
    return () => {
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [deleting]);
  return (
    <div
      className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (!busy && event.currentTarget === event.target) onClose();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        className="card max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto p-6 shadow-2xl"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !busy) {
            event.preventDefault();
            onClose();
          }
          if (event.key === "Tab") {
            const items = Array.from(
              dialog.current?.querySelectorAll<HTMLElement>(
                "input, textarea, button:not(:disabled)",
              ) ?? [],
            );
            const first = items[0],
              last = items[items.length - 1];
            if (!items.length) event.preventDefault();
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
          {deleting
            ? "Delete template?"
            : kind === "create"
              ? "Create template"
              : "Edit template details"}
        </h2>
        {deleting ? (
          <p className="mt-3 break-words text-sm leading-6 text-secondary">
            Delete <strong className="text-foreground">{name}</strong>?
            Workflows created from this template will remain.
          </p>
        ) : (
          <p className="mt-2 text-sm leading-6 text-secondary">
            {kind === "create"
              ? "Save this workflow as a private template. Choose connections again when you use it."
              : "Update the name and description of your template."}
          </p>
        )}
        <form
          className="mt-5 space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy || !title.trim()) return;
            setBusy(true);
            setError("");
            try {
              await onSubmit({
                name: title.trim(),
                description: summary.trim() || null,
              });
              onClose();
            } catch (caught) {
              setError(getErrorMessage(caught));
              setBusy(false);
            }
          }}
        >
          {!deleting && (
            <>
              <div>
                <label
                  htmlFor={`${id}-name`}
                  className="block text-sm font-medium"
                >
                  Template name
                </label>
                <input
                  ref={input}
                  id={`${id}-name`}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  maxLength={120}
                  required
                  readOnly={busy}
                  className="mt-2 h-10 w-full rounded border border-border-strong bg-surface px-3 text-sm outline-none focus:border-accent"
                />
              </div>
              <div>
                <label
                  htmlFor={`${id}-description`}
                  className="block text-sm font-medium"
                >
                  Description{" "}
                  <span className="font-normal text-subtle">(optional)</span>
                </label>
                <textarea
                  id={`${id}-description`}
                  value={summary}
                  onChange={(event) => setSummary(event.target.value)}
                  maxLength={1000}
                  readOnly={busy}
                  rows={3}
                  className="mt-2 w-full resize-y rounded border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:border-accent"
                />
              </div>
            </>
          )}
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-3 pt-2">
            <button
              ref={cancel}
              type="button"
              className="button button-secondary"
              disabled={busy}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={`button ${deleting ? "button-danger" : "button-primary"} min-w-28`}
              disabled={busy || !title.trim()}
            >
              {busy
                ? deleting
                  ? "Deleting…"
                  : "Saving…"
                : deleting
                  ? "Delete template"
                  : kind === "create"
                    ? "Create template"
                    : "Save changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
