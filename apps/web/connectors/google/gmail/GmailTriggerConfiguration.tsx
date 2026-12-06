"use client";
import { useEffect, useState } from "react";
import { api, getErrorMessage } from "../../../lib/api";
import { Select } from "../../../components/Select";

export function GmailTriggerConfiguration({
  metadata,
  onChange,
}: {
  metadata: Record<string, string>;
  onChange: (value: Record<string, string>) => void;
}) {
  const [labels, setLabels] = useState<Array<{ value: string; label: string }>>(
    [],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    setBusy(true);
    setError("");
    setLabels([]);
    void api
      .get(`/api/v1/connections/${metadata.connectionId}/options`, {
        params: { resource: "labels" },
      })
      .then((response) => {
        if (active) setLabels(response.data.options);
      })
      .catch((caught) => {
        if (active) setError(getErrorMessage(caught));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [metadata.connectionId, refresh]);
  const required = ["new_labeled_email", "new_labeled_conversation"].includes(
    metadata.event ?? "",
  );
  function change(key: string, value: string) {
    onChange({ ...metadata, [key]: value });
  }
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-xs font-medium">
            Label or mailbox{" "}
            {required && <span className="text-accent">*</span>}
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => setRefresh((value) => value + 1)}
            className="text-xs text-accent disabled:opacity-50"
          >
            {busy ? "Loading labels…" : "Refresh fields"}
          </button>
        </div>
        <Select
          label="Label or mailbox"
          value={metadata.labelId || ""}
          onChange={(value) => change("labelId", value)}
          options={[
            {
              value: "",
              label: required ? "Choose a label" : "Inbox and all labels",
            },
            ...labels,
          ]}
          searchable
          pairedChevron
          className="w-full"
        />
        {error && (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        )}
        <p className="text-xs leading-5 text-secondary">
          {required
            ? "Choose the label whose newly labeled messages should start this workflow."
            : "Leave this empty to watch all mail, or choose a specific Gmail label."}
        </p>
      </div>
      <div className="space-y-2">
        <label htmlFor="gmail-search" className="block text-xs font-medium">
          {metadata.event === "new_email_matching_search"
            ? "Search query *"
            : "Search keywords"}
        </label>
        <input
          id="gmail-search"
          value={metadata.search || ""}
          maxLength={1000}
          onChange={(event) => change("search", event.target.value)}
          placeholder="from:billing@example.com has:attachment"
          className="w-full rounded border border-border-strong bg-surface p-3 text-sm outline-none focus:border-accent"
        />
        <p className="text-xs leading-5 text-secondary">
          Use Gmail search syntax, such as from:, subject:, or has:attachment.
          Test results can include existing mail; published runs watch new
          matching events.
        </p>
      </div>
      <div className="space-y-2">
        <label htmlFor="gmail-interval" className="block text-xs font-medium">
          Check every (seconds)
        </label>
        <input
          id="gmail-interval"
          type="number"
          min={60}
          max={86400}
          value={metadata.intervalSeconds ?? "60"}
          onChange={(event) => change("intervalSeconds", event.target.value)}
          className="w-full rounded border border-border-strong bg-surface p-3 text-sm outline-none focus:border-accent"
        />
        <p className="text-xs text-secondary">
          Minimum 60 seconds. Gmail triggers use polling.
        </p>
      </div>
    </div>
  );
}
