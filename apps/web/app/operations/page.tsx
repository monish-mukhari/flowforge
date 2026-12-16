"use client";
import { useEffect, useState } from "react";
import { Select } from "../../components/Select";
import { FormSelect } from "../../components/FormSelect";
import { DashboardShell } from "../../components/DashboardShell";
import { PageHeader } from "../../components/PageHeader";
import { WorkflowStore } from "../../components/WorkflowStore";
import { api, getErrorMessage } from "../../lib/api";

type Workflow = {
  id: string;
  name: string;
  folder: string | null;
  tags: string[];
  dailyLimit: number | null;
  retentionDays: number | null;
  manualRole: string;
  notifyFailures: boolean;
  connectionIds: string[];
  storeReaders: { readerId: string; namespace: string }[];
  _count: { zapRuns: number };
};
type Overview = {
  workflows: Workflow[];
  connections: {
    id: string;
    name: string;
    status: string;
    expiresAt: string | null;
  }[];
  trend: { day: string; total: number; failed: number }[];
  templates: { name: string; id: string }[];
  stores: { workflowId: string; namespace: string; _count: number }[];
};
const base = "/api/v1/zap/";
const field =
  "mt-1 block w-full rounded border border-border-strong bg-surface px-3 py-2 text-sm";
const button = "button button-secondary text-sm";
export default function Operations() {
  const [data, setData] = useState<Overview>();
  const [id, setId] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    setData((await api.get<Overview>(base + "operations")).data);
  }
  useEffect(() => {
    void load().catch((e) => setMessage(getErrorMessage(e)));
  }, []);
  async function save(path: string, body: unknown) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await api.post(base + path, body);
      await load();
      setMessage("Saved.");
    } catch (e) {
      setMessage(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  const selected =
    data?.workflows.find((w) => w.id === id) ?? data?.workflows[0];
  const peak = Math.max(1, ...(data?.trend.map((t) => t.total) ?? []));
  return (
    <DashboardShell>
      <main className="workspace-page space-y-5 text-sm">
        <PageHeader title="Operations" />
        <p>
          Manage workflows you own.{" "}
          <a className="text-accent-ink" href="/settings/security">
            Manage login and API keys
          </a>
        </p>
        {message && (
          <p
            role="status"
            className="sticky top-16 z-10 rounded border bg-surface p-3"
          >
            {message}
          </p>
        )}
        {data && (
          <>
            <section className="card p-5">
              <h2 className="text-lg font-medium">Run activity over 14 days</h2>
              {!data.trend.length ? (
                <p className="mt-3">
                  No runs yet.{" "}
                  <a className="text-accent-ink" href="/templates">
                    Choose a template
                  </a>
                  , connect accounts, test each step and publish.
                </p>
              ) : (
                data.trend.map((day) => (
                  <div
                    className="mt-2 flex items-center gap-3 text-xs"
                    key={day.day}
                  >
                    <span>{day.day}</span>
                    <div className="h-3 flex-1 rounded bg-border">
                      <div
                        className="h-full rounded bg-accent"
                        style={{ width: (100 * day.total) / peak + "%" }}
                      />
                    </div>
                    <span>
                      {day.total} runs / {day.failed} failed
                    </span>
                  </div>
                ))
              )}
            </section>
            {selected && (
              <section className="card space-y-4 p-5">
                <label className="block font-medium">
                  Workflow
                  <Select
                    label="Workflow"
                    value={selected.id}
                    onChange={(value) => {
                      setId(value);
                      setMessage("");
                    }}
                    searchable
                    searchLabel="Search workflows"
                    options={data.workflows.map((w) => ({
                      value: w.id,
                      label:
                        (w.folder ? w.folder + " / " : "") +
                        w.name +
                        " (" +
                        w._count.zapRuns +
                        " runs)",
                    }))}
                    className="w-full"
                  />
                </label>
                <form
                  key={selected.id}
                  className="grid gap-4 sm:grid-cols-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = new FormData(e.currentTarget);
                    if (
                      form.get("days") &&
                      !confirm(
                        "Expired run payloads and step history will be removed permanently. Apply retention?",
                      )
                    )
                      return;
                    void save(selected.id + "/policy", {
                      folder: form.get("folder") || null,
                      tags: String(form.get("tags"))
                        .split(",")
                        .map((t) => t.trim())
                        .filter(Boolean),
                      retentionDays: Number(form.get("days")) || null,
                      dailyLimit: Number(form.get("limit")) || null,
                      manualRole: form.get("role"),
                      notifyFailures: form.has("notify"),
                    });
                  }}
                >
                  <label>
                    Folder
                    <input
                      className={field}
                      name="folder"
                      defaultValue={selected.folder ?? ""}
                    />
                  </label>
                  <label>
                    Tags separated by commas
                    <input
                      className={field}
                      name="tags"
                      defaultValue={selected.tags.join(", ")}
                    />
                  </label>
                  <label>
                    Daily run limit (UTC)
                    <input
                      className={field}
                      type="number"
                      min={1}
                      max={100000}
                      name="limit"
                      placeholder="Unlimited"
                      defaultValue={selected.dailyLimit ?? ""}
                    />
                  </label>
                  <label>
                    Keep execution details for days
                    <input
                      className={field}
                      type="number"
                      min={1}
                      max={3650}
                      name="days"
                      placeholder="Keep indefinitely"
                      defaultValue={selected.retentionDays ?? ""}
                    />
                  </label>
                  <label>
                    Minimum role for manual runs
                    <FormSelect
                      label="Minimum role for manual runs"
                      name="role"
                      defaultValue={selected.manualRole}
                      options={[
                        { value: "EDITOR", label: "Editor" },
                        { value: "ADMIN", label: "Administrator" },
                        { value: "OWNER", label: "Owner" },
                      ]}
                    />
                  </label>
                  <label className="flex items-start gap-3 pt-3">
                    <input
                      type="checkbox"
                      name="notify"
                      defaultChecked={selected.notifyFailures}
                    />{" "}
                    Email failures to my verified address (requires server email
                    setup)
                  </label>
                  <button className="button button-primary" disabled={busy}>
                    Save workflow settings
                  </button>
                </form>
                <h2 className="text-lg font-medium">Data Store</h2>
                <p className="break-all">
                  Source workflow ID <code>{selected.id}</code>
                </p>
                <WorkflowStore key={selected.id} id={selected.id} />
                <form
                  key={"grant" + selected.id}
                  className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-start"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = new FormData(e.currentTarget);
                    if (!form.get("reader")) {
                      setMessage("Select a reader workflow.");
                      return;
                    }
                    void save(selected.id + "/store-grant", {
                      readerId: form.get("reader"),
                      namespace: form.get("namespace"),
                      allow: true,
                    });
                  }}
                >
                  <label className="flex min-w-0 flex-col gap-1">
                    Store name
                    <input
                      required
                      className="h-10 w-full rounded border border-border-strong bg-surface px-3 text-sm"
                      name="namespace"
                    />
                  </label>
                  <div className="flex min-w-0 flex-col gap-1">
                    <span>Allow read access from</span>
                    <FormSelect
                      label="Allow read access from"
                      name="reader"
                      placeholder="Select another workflow"
                      options={data.workflows
                        .filter((w) => w.id !== selected.id)
                        .map((w) => ({ value: w.id, label: w.name }))}
                    />
                  </div>
                  <button
                    disabled={busy}
                    className={button + " h-10 w-full sm:mt-6 sm:w-auto"}
                  >
                    Grant read access
                  </button>
                </form>
                {selected.storeReaders.map((g) => (
                  <p key={g.namespace + g.readerId}>
                    {g.namespace} shared with{" "}
                    {data.workflows.find((w) => w.id === g.readerId)?.name}{" "}
                    <button
                      className={button}
                      disabled={busy}
                      onClick={() =>
                        void save(selected.id + "/store-grant", {
                          ...g,
                          allow: false,
                        })
                      }
                    >
                      Revoke
                    </button>
                  </p>
                ))}
              </section>
            )}
            <section className="card space-y-3 p-5">
              <h2 className="text-lg font-medium">All stores</h2>
              {data.stores.map((s) => (
                <button
                  className="block text-accent-ink"
                  onClick={() => setId(s.workflowId)}
                  key={s.workflowId + s.namespace}
                >
                  {data.workflows.find((w) => w.id === s.workflowId)?.name} /{" "}
                  {s.namespace} ({s._count} keys)
                </button>
              ))}
              {!data.stores.length && <p>No stored records.</p>}
            </section>
            <section className="card space-y-3 p-5">
              <h2 className="text-lg font-medium">Connection dependencies</h2>
              {data.connections.map((c) => (
                <div key={c.id}>
                  <strong>{c.name}</strong>{" "}
                  {c.status !== "ACTIVE" ||
                  (c.expiresAt &&
                    Date.parse(c.expiresAt) < Date.now() + 86400000) ? (
                    <a href="/connections" className="text-danger">
                      Check connection or expiry
                    </a>
                  ) : (
                    c.status
                  )}
                  <p className="text-secondary">
                    {data.workflows
                      .filter((w) => w.connectionIds.includes(c.id))
                      .map((w) => w.name)
                      .join(", ") || "No current draft references"}
                  </p>
                </div>
              ))}
            </section>
            {data.templates.length > 0 && (
              <form
                className="card space-y-3 p-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (
                    confirm(
                      "Send a copy including configured field values to this teammate?",
                    )
                  )
                    void save(
                      "share-template",
                      Object.fromEntries(new FormData(e.currentTarget)),
                    );
                }}
              >
                <h2 className="text-lg font-medium">Share a template copy</h2>
                <FormSelect
                  label="Template"
                  name="id"
                  defaultValue={data.templates[0]?.id}
                  options={data.templates.map((t) => ({
                    value: t.id,
                    label: t.name,
                  }))}
                />
                <input
                  className={field}
                  type="email"
                  name="email"
                  aria-label="Teammate email"
                  placeholder="Teammate email"
                  required
                />
                <button className={button} disabled={busy}>
                  Share with teammate
                </button>
              </form>
            )}
          </>
        )}
      </main>
    </DashboardShell>
  );
}
