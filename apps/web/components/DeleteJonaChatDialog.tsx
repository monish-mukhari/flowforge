"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getErrorMessage } from "../lib/api";
import { jonaText } from "../lib/jona";

export function DeleteJonaChatDialog({
  title,
  onCancel,
  onDelete,
}: {
  title: string;
  onCancel: () => void;
  onDelete: () => Promise<void>;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const element = dialog.current;
    element?.showModal();
    cancel.current?.focus();
    return () => {
      element?.close();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <dialog
      ref={dialog}
      aria-labelledby={id}
      aria-describedby={`${id}-description`}
      className="card fixed inset-0 m-auto w-[calc(100vw_-_2rem)] max-w-md p-6 text-foreground [font-family:var(--font-geist-sans)] backdrop:bg-black/60"
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const buttons = Array.from(
          dialog.current?.querySelectorAll<HTMLButtonElement>(
            "button:not(:disabled)",
          ) ?? [],
        );
        const first = buttons[0],
          last = buttons.at(-1);
        if (!first) event.preventDefault();
        else if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (!inFlight.current) onCancel();
      }}
    >
      <h2 id={id} className="text-xl font-medium">
        Delete chat?
      </h2>
      <p
        id={`${id}-description`}
        className="mt-3 text-sm leading-6 text-secondary"
      >
        This permanently deletes “{jonaText(title)}” from your chat history.
        Saved workflows will stay in My workflows.
      </p>
      {error && (
        <p role="alert" className="mt-3 text-sm text-accent">
          {error}
        </p>
      )}
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (inFlight.current) return;
          inFlight.current = true;
          setBusy(true);
          setError("");
          try {
            await onDelete();
          } catch (caught) {
            setError(getErrorMessage(caught));
          } finally {
            inFlight.current = false;
            setBusy(false);
          }
        }}
        className="mt-6 flex justify-end gap-3"
      >
        <button
          ref={cancel}
          type="button"
          disabled={busy}
          className="button button-secondary"
          onClick={onCancel}
        >
          Cancel
        </button>
        <button type="submit" disabled={busy} className="button button-primary">
          {busy ? "Deleting…" : "Delete chat"}
        </button>
      </form>
    </dialog>,
    document.body,
  );
}
