"use client";
import { useEffect, useRef, useState } from "react";
import { api, getErrorMessage } from "../lib/api";
import type { Resource } from "@repo/connectors/catalog";
import { Select } from "./Select";
import { MappingInput } from "./DataMapping";

type Option = { value: string; label: string; description?: string };
export function ConnectionResourceField({
  label,
  connectionId,
  resource,
  spreadsheetId,
  sheetId,
  channel,
  value,
  onChange,
  placeholder,
  required = true,
}: {
  label: string;
  connectionId?: string;
  resource: Resource | "worksheets";
  spreadsheetId?: string;
  sheetId?: string;
  channel?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  required?: boolean;
}) {
  const [options, setOptions] = useState<Option[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [mailQuery, setMailQuery] = useState("");
  const mailbox = resource === "messages" || resource === "threads";
  const [custom, setCustom] = useState(value.includes("{"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const generation = useRef(0);
  const ready = Boolean(
    connectionId &&
      (!["worksheets", "sheet-tabs", "columns", "rows"].includes(resource) ||
        (spreadsheetId && /^[A-Za-z0-9_-]+$/.test(spreadsheetId))) &&
      (!["columns", "rows"].includes(resource) || sheetId) &&
      (resource !== "slack-messages" || channel),
  );
  async function load(nextCursor?: string, current = generation.current) {
    setBusy(true);
    setError("");
    try {
      const response = await api.get(
        `/api/v1/connections/${connectionId}/options`,
        {
          params: {
            resource,
            ...(mailbox && mailQuery ? { search: mailQuery } : {}),
            ...(sheetId ? { sheetId } : {}),
            ...(channel ? { channel } : {}),
            ...(spreadsheetId ? { spreadsheetId } : {}),
            ...(nextCursor ? { cursor: nextCursor } : {}),
          },
        },
      );
      if (generation.current !== current) return;
      setOptions((previous) => {
        const merged: Option[] = nextCursor
          ? [...previous, ...response.data.options]
          : response.data.options;
        return Array.from(
          new Map(merged.map((item) => [item.value, item])).values(),
        );
      });
      setCursor(response.data.nextCursor);
    } catch (caught) {
      if (generation.current === current) setError(getErrorMessage(caught));
    } finally {
      if (generation.current === current) setBusy(false);
    }
  }
  useEffect(() => {
    const timer = setTimeout(
      () => setMailQuery(mailbox ? search.trim() : ""),
      300,
    );
    return () => clearTimeout(timer);
  }, [search, mailbox]);
  useEffect(() => {
    setSearch("");
    setMailQuery("");
  }, [connectionId, resource]);
  useEffect(() => {
    const current = ++generation.current;
    setOptions([]);
    setCursor(null);
    setError("");
    if (ready) void load(undefined, current);
    else setBusy(false);
    return () => {
      generation.current = current + 1;
    };
    // Value changes must not refetch the account's option list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    connectionId,
    resource,
    spreadsheetId,
    sheetId,
    channel,
    ready,
    reload,
    mailQuery,
  ]);
  const filtered = options.filter(
    (item) =>
      mailbox ||
      `${item.label} ${item.value}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const displayed =
    value && !filtered.some((item) => item.value === value)
      ? [
          {
            value,
            label: options.find((item) => item.value === value)?.label || value,
          },
          ...filtered,
        ]
      : filtered;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium">
          {label} {required && <span className="text-accent">*</span>}
        </span>
        <button
          type="button"
          className="text-xs text-secondary underline"
          onClick={() => setCustom(!custom)}
        >
          {custom ? "Choose from account" : "Use custom value"}
        </button>
      </div>
      {custom || !ready ? (
        <MappingInput
          label={label}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          className="w-full rounded-lg border border-border-strong bg-surface px-3 py-3 text-sm"
        />
      ) : (
        <>
          {(mailbox || options.length > 8) && (
            <input
              aria-label={`Search ${label.toLowerCase()}`}
              placeholder={
                mailbox
                  ? "Search Gmail, e.g. from:billing@example.com"
                  : `Search ${label.toLowerCase()}`
              }
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs"
            />
          )}
          <Select
            label={label}
            value={value}
            onChange={onChange}
            className="w-full"
            searchable
            searchLabel={`Search ${label.toLowerCase()}`}
            pairedChevron
            options={[
              {
                value: "",
                label:
                  busy && !options.length
                    ? "Loading options…"
                    : `Choose ${label.toLowerCase()}`,
              },
              ...displayed,
            ]}
          />
          <div className="flex items-center gap-3 text-xs">
            <span className="text-subtle">
              Loaded {options.length} results.
            </span>
            {value && (
              <button
                type="button"
                className="text-accent"
                onClick={() => onChange("")}
              >
                Clear selection
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              className="text-accent disabled:opacity-40"
              onClick={() => setReload((previous) => previous + 1)}
            >
              Refresh options
            </button>
            {cursor && (
              <button
                type="button"
                disabled={busy}
                className="text-accent disabled:opacity-40"
                onClick={() => void load(cursor)}
              >
                Load more
              </button>
            )}
            {busy && (
              <span role="status" className="text-subtle">
                Loading…
              </span>
            )}
          </div>
          {!busy && !error && !options.length && (
            <p className="text-xs text-secondary">
              {resource === "channels"
                ? "No channels found. Invite the FlowForge app to a channel, then refresh."
                : "No options found for this account. Try a custom value."}
            </p>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-xs leading-5 text-danger">
          {error}
        </p>
      )}
      {(custom || !ready) && (
        <p className="text-xs leading-5 text-subtle">
          Enter a value or map data from an earlier step, such as{" "}
          {"{customer.channel}"}.
        </p>
      )}
      {resource === "worksheets" && !custom && ready && (
        <p className="text-xs leading-5 text-subtle">
          Selecting a worksheet appends to columns A–Z. Use a custom value for
          another range.
        </p>
      )}
    </div>
  );
}
