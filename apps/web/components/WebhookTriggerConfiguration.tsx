"use client";
import Link from "next/link";
import { useId, useState } from "react";
import { Select } from "./Select";
import type { AppConnection } from "../lib/types";

function Input({
  label,
  value,
  onChange,
  help,
  placeholder = "Enter text…",
  required = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  help?: string;
  placeholder?: string;
  required?: boolean;
}) {
  const [showHelp, setShowHelp] = useState(false);
  const helpId = useId();
  return (
    <div className="block space-y-2">
      <span className="flex items-center gap-1.5 text-xs font-medium">
        {label}
        {required && <span className="text-accent">*</span>}
        {help && (
          <button
            type="button"
            aria-label={`About ${label}`}
            aria-expanded={showHelp}
            aria-controls={helpId}
            onClick={() => setShowHelp((value) => !value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setShowHelp(false);
            }}
            className="text-subtle"
          >
            &#9432;
          </button>
        )}
      </span>
      <input
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="w-full rounded border border-border-strong bg-surface px-3 py-2.5 text-sm outline-none focus:border-accent"
      />
      {help && showHelp && (
        <span
          id={helpId}
          role="note"
          className="block rounded border border-border bg-surface-strong p-3 text-xs leading-5 text-secondary"
        >
          {help}
        </span>
      )}
    </div>
  );
}
export function WebhookTriggerConfiguration({
  event,
  metadata,
  connections,
  onChange,
}: {
  event: string;
  metadata: Record<string, string>;
  connections: AppConnection[];
  onChange: (metadata: Record<string, string>) => void;
}) {
  const update = (field: string, value: string) =>
    onChange({ ...metadata, [field]: value });
  if (event === "catch_hook")
    return (
      <Input
        label="Pick off a Child Key"
        value={metadata.childKey || ""}
        onChange={(value) => update("childKey", value)}
        help={
          "Optional. Receive the entire JSON payload, or select a nested object using a dot-separated path such as contact or data.customer. If the selected value is an array of objects, each object starts its own run."
        }
      />
    );
  let rows: Array<{ key: string; value: string }> = [];
  try {
    const parsed = JSON.parse(metadata.headers || "{}");
    rows = Array.isArray(parsed)
      ? parsed
      : Object.entries(parsed).map(([key, value]) => ({
          key,
          value: String(value),
        }));
  } catch {
    /* Legacy malformed headers remain visible as an error in validation. */
  }
  const updateRows = (next: typeof rows) =>
    update("headers", JSON.stringify(next));
  return (
    <div className="space-y-5">
      <Input
        label="URL"
        required
        value={metadata.url || ""}
        onChange={(value) => update("url", value)}
        placeholder="https://api.example.com/events"
        help="Use the final public HTTPS URL of a JSON endpoint. Redirects and private network addresses are not supported."
      />
      <Input
        label="Key"
        value={metadata.key || ""}
        onChange={(value) => update("key", value)}
        placeholder="data.items"
        help="Optional path to an object or array of records in the JSON response. Leave blank to use the entire response."
      />
      <Input
        label="Deduplication Key"
        value={metadata.deduplicationKey || ""}
        onChange={(value) => update("deduplicationKey", value)}
        placeholder="id"
        help="Optional field path identifying each record. A value runs once per published version. Leave blank to compare complete records."
      />
      <Input
        label="Polling interval (seconds)"
        required
        value={metadata.intervalSeconds ?? "60"}
        onChange={(value) => update("intervalSeconds", value)}
        placeholder="60"
        help="Check every 10–86,400 seconds. Testing fetches once without starting any actions."
      />
      <div className="space-y-2">
        <span className="block text-xs font-medium">Authentication</span>
        <Select
          label="Polling authentication"
          value={metadata.connectionId || ""}
          onChange={(value) => update("connectionId", value)}
          className="w-full"
          options={[
            { value: "", label: "No authentication" },
            ...connections
              .filter(
                (item) =>
                  item.connectorKey === "http" && item.status === "ACTIVE",
              )
              .map((item) => ({ value: item.id, label: item.name })),
          ]}
        />
        <p className="text-xs leading-5 text-subtle">
          Use a saved HTTP account for Basic Auth, bearer tokens, or API keys.{" "}
          <Link
            href="/connections"
            target="_blank"
            rel="noreferrer"
            className="text-accent underline"
          >
            Manage accounts
          </Link>
        </p>
      </div>
      <div className="space-y-2">
        <span className="block text-xs font-medium">
          Headers <span className="font-normal text-subtle">(optional)</span>
        </span>
        {rows.map((row, index) => (
          <div key={index} className="flex items-start gap-2">
            <input
              aria-label={`Header ${index + 1} name`}
              value={row.key}
              onChange={(event) =>
                updateRows(
                  rows.map((item, i) =>
                    i === index ? { ...item, key: event.target.value } : item,
                  ),
                )
              }
              placeholder="Header name"
              className="min-w-0 flex-1 rounded border border-border-strong bg-surface px-2 py-2 text-xs"
            />
            <input
              aria-label={`Header ${index + 1} value`}
              value={row.value}
              onChange={(event) =>
                updateRows(
                  rows.map((item, i) =>
                    i === index ? { ...item, value: event.target.value } : item,
                  ),
                )
              }
              placeholder="Value"
              className="min-w-0 flex-1 rounded border border-border-strong bg-surface px-2 py-2 text-xs"
            />
            <button
              type="button"
              aria-label={`Remove header ${index + 1}`}
              className="rounded border border-border px-2 py-2 text-xs"
              onClick={() => updateRows(rows.filter((_, i) => i !== index))}
            >
              ×
            </button>
          </div>
        ))}
        <button
          type="button"
          disabled={rows.length >= 20}
          className="rounded border border-border px-3 py-2 text-xs disabled:opacity-40"
          onClick={() => updateRows([...rows, { key: "", value: "" }])}
        >
          + Add value set
        </button>
      </div>
    </div>
  );
}
