"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { changedSteps, type Version } from "../../../lib/version-history";
import { WorkflowStore } from "../../../components/WorkflowStore";
import { RunControls } from "../../../components/RunControls";
import { RunExecution } from "../../../components/RunExecution";
import { Select } from "../../../components/Select";
import { DashboardShell } from "../../../components/DashboardShell";
import { AppIcon } from "../../../components/AppIcon";
import { api, getErrorMessage } from "../../../lib/api";
import type { WorkflowRun, Zap } from "../../../lib/types";
import { HOOKS_URL } from "../../config";

export default function ZapDetails() {
  const { zapId } = useParams<{ zapId: string }>();
  const [zap, setZap] = useState<Zap | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [busyAction, setBusyAction] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftDescription, setDraftDescription] = useState("");
  const [versions, setVersions] = useState<Version[]>([]);
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [runSummary, setRunSummary] = useState<Record<string, number>>({});
  const [expandedRun, setExpandedRun] = useState<string | null>(null);
  const [runFilter, setRunFilter] = useState("");
  const [organizations, setOrganizations] = useState<
    Array<{ id: string; name: string; role: string }>
  >([]);
  const [shareOrganizationId, setShareOrganizationId] = useState("");
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const router = useRouter();

  useEffect(() => {
    api
      .get(`/api/v1/zap/${zapId}`)
      .then((response) => {
        if (!response.data.zap) setError("Workflow not found.");
        else setZap(response.data.zap);
      })
      .catch((caught) => setError(getErrorMessage(caught)));
  }, [router, zapId]);

  useEffect(() => {
    api
      .get("/api/v1/organizations")
      .then((response) =>
        setOrganizations(
          response.data.organizations.filter(
            (organization: { role: string }) => organization.role !== "VIEWER",
          ),
        ),
      )
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!zap) return;
    setDraftName(zap.name);
    setDraftDescription(zap.description ?? "");
    api
      .get(`/api/v1/zap/${zapId}/versions`)
      .then((response) => setVersions(response.data.versions));
  }, [zap, zapId]);

  useEffect(() => {
    if (!zap) return;
    let active = true;
    const loadRuns = () => {
      const query = runFilter ? `?status=${runFilter}` : "";
      void api
        .get(`/api/v1/zap/${zapId}/runs${query}`)
        .then((response) => {
          if (!active) return;
          setRuns(response.data.runs);
          setRunSummary(response.data.summary);
        })
        .catch((caught) => active && setError(getErrorMessage(caught)));
    };
    loadRuns();
    const interval = window.setInterval(loadRuns, 5000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [runFilter, zap, zapId]);

  const hookUrl = zap ? `${HOOKS_URL}/${zap.id}/${zap.webhookToken}` : "";
  const canEdit =
    !zap?.accessRole || ["OWNER", "ADMIN", "EDITOR"].includes(zap.accessRole);
  const canManage =
    !zap?.accessRole || ["OWNER", "ADMIN"].includes(zap.accessRole);
  const curl = `curl -X POST "${hookUrl}" -H "Content-Type: application/json" -d '{"customer":{"name":"Ada","email":"ada@example.com"},"payment":{"amount":"0.01"}}'`;
  async function copy(value: string, key: string) {
    await navigator.clipboard.writeText(value);
    setCopied(key);
    setTimeout(() => setCopied(""), 1600);
  }

  async function lifecycle(action: "publish" | "pause" | "resume" | "archive") {
    setBusyAction(action);
    setError("");
    try {
      const response = await api.post(`/api/v1/zap/${zapId}/${action}`);
      setZap(response.data.zap);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusyAction("");
    }
  }

  async function duplicate() {
    setBusyAction("duplicate");
    try {
      const response = await api.post(`/api/v1/zap/${zapId}/duplicate`);
      router.push(`/zap/${response.data.zapId}`);
    } catch (caught) {
      setError(getErrorMessage(caught));
      setBusyAction("");
    }
  }

  async function shareWorkflow() {
    if (!shareOrganizationId) return;
    setBusyAction("share");
    try {
      const response = await api.post(`/api/v1/zap/${zapId}/share`, {
        organizationId: shareOrganizationId,
      });
      setZap(response.data.zap);
      setShareOrganizationId("");
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusyAction("");
    }
  }

  async function deleteWorkflow() {
    if (!zap) return;
    setBusyAction("delete");
    setError("");
    try {
      await api.delete(`/api/v1/zap/${zap.id}`);
      router.replace("/dashboard");
    } catch (caught) {
      setError(getErrorMessage(caught));
      setBusyAction("");
    }
  }

  async function saveDetails() {
    setBusyAction("save");
    try {
      const response = await api.patch(`/api/v1/zap/${zapId}`, {
        name: draftName,
        description: draftDescription || null,
      });
      setZap(response.data.zap);
      setEditing(false);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusyAction("");
    }
  }

  async function moveAction(actionIndex: number, direction: -1 | 1) {
    if (!zap) return;
    const ordered = [...zap.actions].sort(
      (a, b) => a.sortingOrder - b.sortingOrder,
    );
    const target = actionIndex + direction;
    if (target < 0 || target >= ordered.length) return;
    const current = ordered[actionIndex]!;
    ordered[actionIndex] = ordered[target]!;
    ordered[target] = current;
    setBusyAction("order");
    try {
      const response = await api.put(`/api/v1/zap/${zapId}/actions/order`, {
        actionIds: ordered.map((action) => action.id),
      });
      setZap(response.data.zap);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusyAction("");
    }
  }

  async function runNow() {
    if (!zap?.publishedVersion) return;
    const input = window.prompt(
      "Enter trigger data as a JSON object for the published workflow.",
      "{}",
    );
    if (input === null) return;
    try {
      const metadata = JSON.parse(input);
      if (!metadata || typeof metadata !== "object" || Array.isArray(metadata))
        throw new SyntaxError();
      if (
        !window.confirm(
          "Run published version " +
            zap.publishedVersion +
            " now? This executes real actions, including any messages or payments.",
        )
      )
        return;
      setBusyAction("manual");
      setError("");
      const response = await api.post(`/api/v1/zap/${zapId}/runs/manual`, {
        metadata,
        version: zap.publishedVersion,
      });
      setRuns((current) => [response.data.run, ...current]);
      setExpandedRun(response.data.run.id);
    } catch (error) {
      setError(
        error instanceof SyntaxError
          ? "Enter a valid JSON object."
          : getErrorMessage(error),
      );
    } finally {
      setBusyAction("");
    }
  }
  async function replayRun(runId: string, resume = false) {
    if (
      !window.confirm(
        resume
          ? "Check whether the failed action already took effect. Resume here and run the remaining steps?"
          : "Replay every step? This can repeat successful emails, payments and other writes.",
      )
    )
      return;
    setBusyAction(`replay:${runId}`);
    setError("");
    try {
      const response = await api.post(
        `/api/v1/zap/${zapId}/runs/${runId}/replay`,
        { mode: resume ? "resume" : "full" },
      );
      setRuns((current) => [response.data.run, ...current]);
      setExpandedRun(response.data.run.id);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusyAction("");
    }
  }

  return (
    <DashboardShell>
      <main className="workspace-page">
        <Link
          href="/dashboard"
          className="text-sm font-medium text-secondary hover:text-foreground"
        >
          ← All workflows
        </Link>
        {error && (
          <div className="mt-8 rounded-lg bg-danger-soft p-5 text-danger">
            {error}
          </div>
        )}
        {!zap && !error && (
          <div className="mt-8 h-72 animate-pulse rounded-lg bg-surface" />
        )}
        {zap && (
          <>
            <section className="card mt-5 overflow-visible">
              <div className="flex flex-col gap-6 p-5 sm:p-7 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="mb-2 text-xs font-medium uppercase tracking-[0.14em] text-subtle">
                    Workflow
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <h1 className="min-w-0 text-3xl font-medium tracking-[-0.04em] sm:text-4xl">
                      {editing ? (
                        <input
                          value={draftName}
                          onChange={(event) => setDraftName(event.target.value)}
                          className="w-full max-w-xl rounded-lg border border-border-strong px-3 py-2 text-2xl font-medium sm:text-3xl"
                        />
                      ) : (
                        zap.name
                      )}
                    </h1>
                    <WorkflowStatus status={zap.status} />
                  </div>
                  {!editing && zap.description && (
                    <p className="mt-3 max-w-2xl text-sm leading-6 text-secondary">
                      {zap.description}
                    </p>
                  )}
                  {editing && (
                    <textarea
                      value={draftDescription}
                      onChange={(event) =>
                        setDraftDescription(event.target.value)
                      }
                      placeholder="Describe what this workflow does"
                      className="mt-4 w-full max-w-2xl rounded-lg border border-border-strong p-3 text-sm"
                      rows={2}
                    />
                  )}
                  <p className="mt-3 truncate font-mono text-xs text-subtle">
                    ID: {zap.id}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2 lg:max-w-md lg:justify-end">
                  {!editing && canManage && organizations.length > 0 && (
                    <div className="order-last mt-3 flex basis-full items-center gap-2">
                      <Select
                        label="Share workflow with workspace"
                        value={shareOrganizationId}
                        onChange={setShareOrganizationId}
                        className="min-w-0 flex-1"
                        options={[
                          { value: "", label: "Choose workspace" },
                          ...organizations.map((organization) => ({
                            value: organization.id,
                            label: organization.name,
                          })),
                        ]}
                      />
                      <button
                        onClick={() => void shareWorkflow()}
                        disabled={!shareOrganizationId || !!busyAction}
                        className="button button-primary disabled:cursor-not-allowed"
                      >
                        {busyAction === "share" ? "Sharing…" : "Share"}
                      </button>
                    </div>
                  )}
                  {editing ? (
                    <>
                      <button
                        onClick={() => {
                          setEditing(false);
                          setDraftName(zap.name);
                          setDraftDescription(zap.description ?? "");
                        }}
                        disabled={!!busyAction}
                        className="button button-secondary text-sm disabled:opacity-50"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={saveDetails}
                        disabled={!!busyAction}
                        className="button button-primary text-sm disabled:opacity-50"
                      >
                        Save changes
                      </button>
                    </>
                  ) : (
                    canEdit &&
                    zap.status !== "ARCHIVED" && (
                      <button
                        onClick={() => lifecycle("publish")}
                        disabled={!!busyAction}
                        className="button button-primary text-sm disabled:opacity-50"
                      >
                        {busyAction === "publish"
                          ? "Publishing…"
                          : "Publish version"}
                      </button>
                    )
                  )}
                  {!editing && canEdit && zap.status !== "ARCHIVED" && (
                    <button
                      onClick={() => router.push(`/zap/create?edit=${zap.id}`)}
                      className="button button-secondary text-sm"
                    >
                      Edit workflow
                    </button>
                  )}
                  {canEdit && zap.status === "PUBLISHED" && (
                    <button
                      onClick={runNow}
                      disabled={!!busyAction}
                      className="button button-primary text-sm"
                    >
                      {busyAction === "manual" ? "Starting..." : "Run now"}
                    </button>
                  )}
                  {canEdit && zap.status === "PUBLISHED" && (
                    <button
                      onClick={() => lifecycle("pause")}
                      disabled={!!busyAction}
                      className="button button-secondary text-sm"
                    >
                      Pause
                    </button>
                  )}
                  {canEdit && zap.status === "PAUSED" && (
                    <button
                      onClick={() => lifecycle("resume")}
                      disabled={!!busyAction}
                      className="button button-secondary text-sm"
                    >
                      Resume
                    </button>
                  )}
                  {!editing && (
                    <div
                      className="relative"
                      onKeyDown={(event) => {
                        if (event.key === "Escape") {
                          setMoreMenuOpen(false);
                          event.currentTarget.querySelector("button")?.focus();
                        }
                      }}
                      onBlur={(event) => {
                        if (!event.currentTarget.contains(event.relatedTarget))
                          setMoreMenuOpen(false);
                      }}
                    >
                      <button
                        type="button"
                        aria-haspopup="menu"
                        aria-expanded={moreMenuOpen}
                        onClick={() => setMoreMenuOpen((open) => !open)}
                        className="button button-secondary flex w-10 text-xl"
                        aria-label="More workflow actions"
                      >
                        <span aria-hidden="true">⋯</span>
                      </button>
                      {moreMenuOpen && (
                        <div
                          role="menu"
                          className="dropdown-panel absolute right-0 top-[calc(100%+8px)] z-40 w-52"
                        >
                          <button
                            role="menuitem"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              void duplicate();
                            }}
                            disabled={!!busyAction}
                            className="w-full rounded-lg px-3 py-2.5 text-left text-sm font-medium hover:bg-background disabled:opacity-50"
                          >
                            Duplicate workflow
                          </button>
                          {canManage && zap.status !== "ARCHIVED" && (
                            <button
                              role="menuitem"
                              onClick={() => {
                                setMoreMenuOpen(false);
                                void lifecycle("archive");
                              }}
                              disabled={!!busyAction}
                              className="w-full rounded-lg px-3 py-2.5 text-left text-sm font-medium hover:bg-background disabled:opacity-50"
                            >
                              Archive workflow
                            </button>
                          )}
                          {canManage && (
                            <>
                              <div className="my-1 border-t border-border" />
                              <button
                                role="menuitem"
                                onClick={() => {
                                  setMoreMenuOpen(false);
                                  setConfirmDelete(true);
                                }}
                                disabled={!!busyAction}
                                className="w-full rounded-lg px-3 py-2.5 text-left text-sm font-medium text-danger hover:bg-danger-soft disabled:opacity-50"
                              >
                                Delete workflow
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </section>
            {zap.trigger?.triggerId === "webhook" ? (
              <section className="card mt-6 p-5 sm:p-6">
                <div className="flex items-center gap-3">
                  <AppIcon app={zap.trigger?.type} />
                  <div>
                    <h2 className="font-medium">Webhook endpoint</h2>
                    <p className="text-xs text-subtle">
                      Send GET, POST, or PUT requests here to start the
                      published workflow.
                    </p>
                  </div>
                </div>
                <div className="mt-5 flex flex-col gap-2 sm:flex-row">
                  <code className="min-w-0 flex-1 overflow-x-auto rounded-lg border border-border bg-background px-4 py-3 text-xs leading-5">
                    {hookUrl}
                  </code>
                  <button
                    onClick={() => copy(hookUrl, "url")}
                    className="button button-primary text-sm"
                  >
                    {copied === "url" ? "Copied!" : "Copy URL"}
                  </button>
                </div>
              </section>
            ) : (
              <section className="card mt-6 p-5 sm:p-6">
                <h2 className="font-medium">
                  {zap.trigger?.triggerId === "polling"
                    ? "Polling trigger"
                    : zap.trigger?.triggerId === "gmail"
                      ? "Gmail trigger"
                      : zap.trigger?.triggerId === "google-sheets"
                        ? "Google Sheets trigger"
                        : "Schedule trigger"}
                </h2>
                <p className="mt-2 break-all text-xs text-secondary">
                  {zap.trigger?.triggerId === "polling"
                    ? String(
                        zap.trigger.metadata?.url ||
                          "Configure the endpoint in the builder",
                      )
                    : zap.trigger?.triggerId === "gmail"
                      ? "Checks the connected Gmail account for matching events. New mail events watch recent mail after publication."
                      : zap.trigger?.triggerId === "google-sheets"
                        ? "Checks the connected spreadsheet for matching events."
                        : "Runs at its configured interval"}
                </p>
                {zap.trigger?.triggerId === "gmail" &&
                  zap.gmailStates
                    ?.filter(
                      (state) =>
                        state.version.version === zap.publishedVersion &&
                        state.lastError,
                    )
                    .map((state) => (
                      <p
                        key={state.versionId}
                        role="alert"
                        className="mt-3 text-xs text-danger"
                      >
                        {state.lastError}
                      </p>
                    ))}
              </section>
            )}
            <div className="mt-6 grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(380px,0.85fr)]">
              <section className="card min-w-0 p-5 sm:p-6">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-medium">Workflow steps</h2>
                    <p className="mt-1 text-xs text-subtle">
                      Trigger and actions run from top to bottom.
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-surface-strong px-2.5 py-1 text-xs font-medium uppercase tracking-wide text-secondary">
                    {zap.actions.length + 1} steps
                  </span>
                </div>
                <div className="mt-4">
                  <ReadOnlyStep
                    number={1}
                    label="Trigger"
                    title={zap.trigger?.type.name || "Webhook"}
                    app={zap.trigger?.type}
                  />
                  {[...zap.actions]
                    .sort((a, b) => a.sortingOrder - b.sortingOrder)
                    .map((action, index) => (
                      <div key={action.id}>
                        <div className="ml-7 h-7 w-0.5 bg-border-strong" />
                        <div className="flex items-stretch gap-2">
                          <div className="min-w-0 flex-1">
                            <ReadOnlyStep
                              number={index + 2}
                              label="Action"
                              title={action.type.name}
                              app={action.type}
                              detail={describeMetadata(action.metadata)}
                            />
                          </div>
                          {editing && (
                            <div className="flex flex-col justify-center gap-1">
                              <button
                                disabled={index === 0 || !!busyAction}
                                onClick={() => moveAction(index, -1)}
                                className="rounded border px-2 text-xs"
                              >
                                ↑
                              </button>
                              <button
                                disabled={
                                  index === zap.actions.length - 1 ||
                                  !!busyAction
                                }
                                onClick={() => moveAction(index, 1)}
                                className="rounded border px-2 text-xs"
                              >
                                ↓
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                </div>
              </section>
              <section className="card min-w-0 p-5 sm:p-6">
                <h2 className="text-lg font-medium">
                  Test and connect your trigger
                </h2>
                <p className="mt-1 text-xs text-subtle">
                  Use the builder to capture samples without running actions.
                  The live command below executes published workflow actions.
                </p>
                <div className="mt-4 rounded-lg border border-border bg-surface-muted p-5 text-foreground">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium uppercase tracking-wider text-subtle">
                      Terminal
                    </span>
                    <button
                      onClick={() => copy(curl, "curl")}
                      className="text-xs font-medium text-accent-ink"
                    >
                      {copied === "curl" ? "Copied!" : "Copy command"}
                    </button>
                  </div>
                  {canEdit && (
                    <Link
                      href={`/zap/create?edit=${zap.id}`}
                      className="mt-3 inline-block rounded border border-border px-3 py-2 text-xs font-medium text-accent"
                    >
                      Test trigger in the builder
                    </Link>
                  )}
                  {zap.trigger?.triggerId === "webhook" && (
                    <pre className="mt-5 max-h-44 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-surface/5 p-3 font-mono text-xs leading-6 text-secondary">
                      {curl}
                    </pre>
                  )}
                </div>
                <div className="mt-4 rounded-lg bg-background p-4 text-xs leading-5 text-secondary">
                  <strong className="text-foreground">Template tip</strong>
                  <br />
                  Fields such as{" "}
                  <code className="rounded bg-surface-strong px-1">
                    {"{customer.email}"}
                  </code>{" "}
                  are replaced using values from this webhook JSON.
                </div>
              </section>
            </div>
            <section className="card mt-6 p-5 sm:p-7">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-xl font-medium">Run history</h2>
                  <p className="mt-1 text-xs text-subtle">
                    Durable runs, step attempts, retries, and replay status
                    refresh every five seconds.
                  </p>
                </div>
                <Select
                  label="Filter runs by status"
                  value={runFilter}
                  onChange={setRunFilter}
                  options={[
                    { value: "", label: "All runs" },
                    ...[
                      "QUEUED",
                      "WAITING_APPROVAL",
                      "CANCELLED",
                      "RUNNING",
                      "SUCCEEDED",
                      "FAILED",
                      "DEAD_LETTER",
                    ].map((status) => ({
                      value: status,
                      label: `${status
                        .toLowerCase()
                        .replaceAll("_", " ")
                        .replace(/^./, (letter) =>
                          letter.toUpperCase(),
                        )} (${runSummary[status] ?? 0})`,
                    })),
                  ]}
                />
              </div>
              {runs.length === 0 ? (
                <div className="mt-5 rounded-lg bg-background p-5 text-sm text-secondary">
                  No workflow runs match this filter yet.
                </div>
              ) : (
                <div className="mt-5 space-y-3">
                  {runs.map((run) => (
                    <article
                      key={run.id}
                      className="overflow-hidden rounded-lg border border-border"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedRun((current) =>
                            current === run.id ? null : run.id,
                          )
                        }
                        className="flex w-full flex-wrap items-center gap-3 p-4 text-left hover:bg-surface-muted"
                      >
                        <RunStatus status={run.status} />
                        <span className="font-mono text-xs text-secondary">
                          {run.id.slice(0, 8)}
                        </span>
                        <span className="text-xs text-subtle">
                          Version {run.workflowVersion?.version ?? "legacy"}
                        </span>
                        <span className="ml-auto text-xs text-subtle">
                          {new Date(run.createdAt).toLocaleString()}
                        </span>
                      </button>
                      {expandedRun === run.id && (
                        <div className="border-t border-border bg-surface-muted p-4">
                          {run.lastError && (
                            <div className="mb-3 rounded-lg bg-danger-soft p-3 text-xs text-danger">
                              {run.lastError}
                            </div>
                          )}
                          {canEdit && <RunControls run={run} zapId={zapId} />}
                          <RunExecution run={run} />
                          {["FAILED", "DEAD_LETTER"].includes(run.status) && (
                            <>
                              <button
                                type="button"
                                onClick={() => replayRun(run.id, true)}
                                disabled={busyAction === `replay:${run.id}`}
                                className="button button-primary mt-4 disabled:opacity-50"
                              >
                                {busyAction === `replay:${run.id}`
                                  ? "Replaying…"
                                  : "Resume from failed step"}
                              </button>
                              <button
                                type="button"
                                onClick={() => replayRun(run.id)}
                                disabled={busyAction === `replay:${run.id}`}
                                className="button button-secondary mt-4 disabled:opacity-50"
                              >
                                {busyAction === `replay:${run.id}`
                                  ? "Replaying…"
                                  : "Replay all steps"}
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
            {canEdit && <WorkflowStore key={zap.id} id={zap.id} />}
            {versions.length > 0 && (
              <section className="card mt-8 p-5 sm:p-7">
                <h2 className="text-xl font-medium">Published versions</h2>
                <div className="mt-3 space-y-2">
                  {versions.map((version, index) => (
                    <div
                      key={version.id}
                      className="flex flex-wrap items-start justify-between gap-3 rounded-lg bg-background px-3 py-3 text-sm"
                    >
                      <div>
                        <strong>Version {version.version}</strong>
                        {versions[index + 1] && version.definition && (
                          <details className="my-2">
                            <summary className="cursor-pointer">
                              Compare with v{versions[index + 1]!.version}
                            </summary>
                            <p>
                              {changedSteps(version, versions[index + 1]!).join(
                                ", ",
                              ) || "No changes"}
                            </p>
                          </details>
                        )}
                        {canEdit && (
                          <Link
                            className="button button-secondary ml-3 text-sm"
                            href={`/zap/create?restore=${zap.id}/${version.id}`}
                          >
                            Restore as new draft
                          </Link>
                        )}
                      </div>
                      <span className="text-subtle">
                        {new Date(version.publishedAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </main>
      {confirmDelete && zap && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-workflow-title"
        >
          <div className="card w-full max-w-md p-6 shadow-2xl">
            <h2 id="delete-workflow-title" className="text-xl font-medium">
              Delete workflow?
            </h2>
            <p className="mt-2 text-sm leading-6 text-secondary">
              This permanently deletes{" "}
              <strong className="text-foreground">{zap.name}</strong> and its
              run history. This cannot be undone.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                disabled={!!busyAction}
                className="rounded-lg border border-border-strong px-4 py-2.5 text-sm font-medium hover:bg-background disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={deleteWorkflow}
                disabled={!!busyAction}
                className="button button-danger text-sm disabled:opacity-50"
              >
                {busyAction === "delete" ? "Deleting…" : "Delete workflow"}
              </button>
            </div>
          </div>
        </div>
      )}
    </DashboardShell>
  );
}

function WorkflowStatus({ status }: { status: string }) {
  const styles: Record<string, string> = {
    PUBLISHED: "bg-success-soft text-success ring-success-border",
    PAUSED: "bg-warning-soft text-warning ring-warning-border",
    ARCHIVED: "bg-surface-muted text-secondary ring-border",
    DRAFT: "bg-accent-soft text-accent-ink ring-accent-border",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium uppercase tracking-[0.08em] ring-1 ring-inset ${styles[status] ?? styles.DRAFT}`}
    >
      <span
        className="h-1.5 w-1.5 rounded-full bg-current"
        aria-hidden="true"
      />
      {status.replace("_", " ")}
    </span>
  );
}

function RunStatus({ status }: { status: WorkflowRun["status"] }) {
  const styles: Record<WorkflowRun["status"], string> = {
    WAITING_APPROVAL: "bg-warning-soft text-warning",
    CANCELLED: "bg-surface-muted text-subtle",
    QUEUED: "bg-warning-soft text-warning",
    RUNNING: "bg-blue-100 text-blue-800",
    SUCCEEDED: "bg-success-soft text-success",
    FAILED: "bg-danger-soft text-danger",
    DEAD_LETTER: "bg-rose-950 text-white",
  };
  return (
    <span
      className={`rounded-full px-2.5 py-1 text-xs font-medium ${styles[status]}`}
    >
      {status.replace("_", " ")}
    </span>
  );
}

function ReadOnlyStep({
  number,
  label,
  title,
  app,
  detail,
}: {
  number: number;
  label: string;
  title: string;
  app?: { id: string; name: string } | null;
  detail?: string;
}) {
  return (
    <div className="card flex min-w-0 items-center gap-4 border-border-strong p-4">
      <AppIcon app={app} />
      <div className="min-w-0">
        <div className="text-xs font-medium uppercase tracking-wider text-subtle">
          {number}. {label}
        </div>
        <div className="font-medium">{title}</div>
        {detail && (
          <div className="mt-0.5 line-clamp-2 break-words text-xs text-subtle">
            {detail}
          </div>
        )}
      </div>
      <span className="ml-auto text-success">✓</span>
    </div>
  );
}
function describeMetadata(metadata?: Record<string, unknown>) {
  if (!metadata) return undefined;
  return Object.entries(metadata)
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join(" · ");
}
