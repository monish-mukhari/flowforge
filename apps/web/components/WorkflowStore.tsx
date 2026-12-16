"use client";
import { useState } from "react";
import { api, getErrorMessage } from "../lib/api";
type Entry = {
  namespace: string;
  key: string;
  value: unknown;
  updatedAt: string;
  expiresAt?: string | null;
};
type Results = { entries: Entry[]; total: number; count: number };
const empty = {
  namespace: "",
  key: "",
  text: "",
  expiresAt: "",
  expected: null as string | null,
};
export function WorkflowStore({ id }: { id: string }) {
  const [data, setData] = useState<Results>();
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState<typeof empty | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const url = "/api/v1/zap/" + id + "/store";
  async function load(next = page, q = query) {
    setBusy(true);
    setError("");
    try {
      const response = await api.get<Results>(url, {
        params: { q, page: next },
      });
      setPage(next);
      setQuery(q);
      setData(response.data);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function transfer(file?: File) {
    setBusy(true);
    setError("");
    try {
      if (file) {
        if (file.size > 256000)
          throw new RangeError("Choose a CSV up to 64,000 characters.");
        const text = await file.text();
        if (text.length > 64000)
          throw new RangeError("Choose a CSV up to 64,000 characters.");
        if (
          !window.confirm(
            "Import new keys from " +
              file.name +
              "? Duplicate keys will cancel the entire import.",
          )
        )
          return;
        await api.post(url + "/import", { text });
        setSearch("");
        await load(1, "");
      } else {
        const response = await api.get<{ text: string }>(url + "/csv", {
          params: { q: query },
        });
        const href = URL.createObjectURL(
          new Blob([response.data.text], { type: "text/csv;charset=utf-8" }),
        );
        const a = document.createElement("a");
        a.href = href;
        a.download = "store-" + id + ".csv";
        a.click();
        setTimeout(() => URL.revokeObjectURL(href), 1000);
      }
    } catch (e) {
      setError(e instanceof RangeError ? e.message : getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function save(remove?: Entry) {
    if (
      remove &&
      !window.confirm(
        "Delete " +
          remove.namespace +
          " / " +
          remove.key +
          " from this workflow?",
      )
    )
      return;
    if (!remove && !draft) return;
    setBusy(true);
    setError("");
    try {
      await api.post(
        url,
        remove
          ? {
              op: "delete",
              namespace: remove.namespace,
              key: remove.key,
              expected: remove.updatedAt,
            }
          : {
              op: "set",
              namespace: draft!.namespace,
              key: draft!.key,
              value: JSON.parse(draft!.text),
              expected: draft!.expected,
              expiresAt: draft!.expiresAt
                ? new Date(draft!.expiresAt + "Z").toISOString()
                : null,
            },
      );
      setDraft(null);
      await load(
        remove && page > 1 && data?.entries.length === 1 ? page - 1 : page,
      );
    } catch (e) {
      setError(
        e instanceof SyntaxError
          ? 'Enter valid JSON. Put quotes around text, for example "Ada".'
          : getErrorMessage(e),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details
      className="card mt-6 p-5 sm:p-7"
      onToggle={(e) => {
        if (e.currentTarget.open && !data && !busy) void load();
      }}
    >
      <summary className="cursor-pointer text-xl font-medium">
        Data Store{" "}
        {data && (
          <span className="text-sm text-subtle">{data.total} / 1,000 keys</span>
        )}
      </summary>
      <p className="my-3 text-sm text-subtle">
        Changes apply to this workflow across published versions. Keep
        credentials in Connections.
      </p>
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void load(1, search);
          }}
        >
          <input
            className="input min-w-0 flex-1"
            aria-label="Search stores and keys"
            placeholder="Search stores and keys"
            maxLength={128}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button className="button button-secondary">Search</button>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => load()}
          >
            Refresh
          </button>
          <button
            type="button"
            disabled={!!draft}
            className="button button-primary"
            onClick={() => setDraft(empty)}
          >
            Add record
          </button>
        </form>
        <details>
          <summary className="cursor-pointer text-sm">
            CSV import and export
          </summary>
          <p className="my-2 text-xs text-subtle">
            Export all search results. Each cell contains JSON. Import adds new
            keys only. Up to 64,000 characters.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              className="button button-secondary"
              type="button"
              onClick={() => transfer()}
            >
              Export CSV
            </button>
            <label className="min-w-0 text-sm">
              Import CSV
              <input
                className="block max-w-full"
                type="file"
                accept=".csv,text/csv"
                disabled={!!draft}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void transfer(file);
                }}
              />
            </label>
          </div>
        </details>
        {draft && (
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <label>
              Store name
              <input
                className="input w-full"
                required
                pattern="[a-zA-Z0-9_\-]+"
                maxLength={64}
                readOnly={!!draft.expected}
                value={draft.namespace}
                onChange={(e) =>
                  setDraft({ ...draft, namespace: e.target.value })
                }
              />
            </label>
            <label>
              Key
              <input
                className="input w-full"
                required
                maxLength={128}
                readOnly={!!draft.expected}
                value={draft.key}
                onChange={(e) => setDraft({ ...draft, key: e.target.value })}
              />
            </label>
            <label>
              Expiry in UTC (optional)
              <input
                className="input w-full"
                type="datetime-local"
                step="1"
                value={draft.expiresAt}
                onChange={(e) =>
                  setDraft({ ...draft, expiresAt: e.target.value })
                }
              />
            </label>
            <label>
              Value (JSON)
              <textarea
                className="input min-h-28 w-full font-mono"
                required
                value={draft.text}
                onChange={(e) => setDraft({ ...draft, text: e.target.value })}
              />
            </label>
            <div className="flex gap-2">
              <button className="button button-primary">Save record</button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => {
                  setDraft(null);
                  setError("");
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        {busy && <p role="status">Loading...</p>}
        {data && !busy && data.entries.length === 0 && <p>No records found.</p>}
        {data?.entries.map((entry) => (
          <div
            key={JSON.stringify([entry.namespace, entry.key])}
            className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3"
          >
            <div className="min-w-0 flex-1">
              <strong className="break-all">
                {entry.namespace} / {entry.key}
                {entry.expiresAt && (
                  <span className="block text-xs text-secondary">
                    Expires {new Date(entry.expiresAt).toLocaleString()}
                  </span>
                )}
              </strong>
              <p className="text-xs text-subtle">
                {new Date(entry.updatedAt).toLocaleString()}
              </p>
              <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-all text-xs">
                {JSON.stringify(entry.value)}
              </pre>
            </div>
            <button
              disabled={!!draft}
              className="button button-secondary"
              onClick={() =>
                setDraft({
                  namespace: entry.namespace,
                  key: entry.key,
                  text: JSON.stringify(entry.value),
                  expected: entry.updatedAt,
                  expiresAt: entry.expiresAt?.slice(0, 19) ?? "",
                })
              }
            >
              Edit
            </button>
            <button
              disabled={!!draft}
              className="button button-secondary"
              onClick={() => save(entry)}
            >
              Delete
            </button>
          </div>
        ))}
        {data && data.count > 10 && (
          <div className="flex items-center gap-3">
            <button disabled={page <= 1} onClick={() => load(page - 1)}>
              Previous
            </button>
            Page {page} of {Math.ceil(data.count / 10)}
            <button
              disabled={page * 10 >= data.count}
              onClick={() => load(page + 1)}
            >
              Next
            </button>
          </div>
        )}
      </fieldset>
    </details>
  );
}
