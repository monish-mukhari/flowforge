"use client";

import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Select } from "../../components/Select";
import { PageHeader } from "../../components/PageHeader";
import { DashboardShell } from "../../components/DashboardShell";
import { api, getErrorMessage } from "../../lib/api";
import type { RunMetrics, RunNotification, WorkflowRun } from "../../lib/types";

const statuses = [
  "QUEUED",
  "RUNNING",
  "SUCCEEDED",
  "FAILED",
  "DEAD_LETTER",
] as const;
const emptyMetrics: RunMetrics = {
  total: 0,
  successful: 0,
  failed: 0,
  active: 0,
  successRate: null,
  averageDurationMs: null,
  p95DurationMs: null,
  retryingSteps: 0,
  unreadNotifications: 0,
};

export default function RunHistoryPage() {
  return (
    <Suspense>
      <RunHistoryContent />
    </Suspense>
  );
}

function RunHistoryContent() {
  const searchParams = useSearchParams();
  const workflowId = searchParams.get("workflowId");
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [summary, setSummary] = useState<Record<string, number>>({});
  const [metrics, setMetrics] = useState<RunMetrics>(emptyMetrics);
  const [notifications, setNotifications] = useState<RunNotification[]>([]);
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState<"newest" | "oldest">("newest");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [expandedRun, setExpandedRun] = useState<string | null>(null);
  const [busyRun, setBusyRun] = useState<string | null>(null);
  const [error, setError] = useState("");

  const query = useMemo(() => {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: "20",
      sort,
    });
    if (filter) params.set("status", filter);
    if (workflowId) params.set("workflowId", workflowId);
    if (search.trim()) params.set("search", search.trim());
    if (from) params.set("from", new Date(`${from}T00:00:00`).toISOString());
    if (to) params.set("to", new Date(`${to}T23:59:59.999`).toISOString());
    return params.toString();
  }, [filter, from, page, search, sort, to, workflowId]);

  useEffect(() => {
    let active = true;
    const loadOperations = () => {
      void Promise.all([
        api.get(`/api/v1/zap/runs?${query}`),
        api.get(`/api/v1/zap/runs/metrics?${query}`),
        api.get("/api/v1/zap/notifications?pageSize=5"),
      ])
        .then(([runsResponse, metricsResponse, notificationResponse]) => {
          if (!active) return;
          setRuns(runsResponse.data.runs);
          setSummary(runsResponse.data.summary);
          setTotalPages(Math.max(1, runsResponse.data.pagination.totalPages));
          setMetrics(metricsResponse.data.metrics);
          setNotifications(notificationResponse.data.notifications);
          setError("");
        })
        .catch((caught) => active && setError(getErrorMessage(caught)));
    };
    loadOperations();
    const interval = window.setInterval(loadOperations, 5000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [query]);

  function resetPage() {
    setPage(1);
  }

  async function replayRun(run: WorkflowRun) {
    if (!run.zap) return;
    setBusyRun(run.id);
    setError("");
    try {
      const response = await api.post(
        `/api/v1/zap/${run.zap.id}/runs/${run.id}/replay`,
      );
      setRuns((current) => [
        { ...response.data.run, zap: run.zap },
        ...current,
      ]);
      setExpandedRun(response.data.run.id);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusyRun(null);
    }
  }

  async function markAllRead() {
    try {
      await api.post("/api/v1/zap/notifications/read-all");
      const now = new Date().toISOString();
      setNotifications((current) =>
        current.map((item) => ({ ...item, readAt: item.readAt ?? now })),
      );
      setMetrics((current) => ({ ...current, unreadNotifications: 0 }));
    } catch (caught) {
      setError(getErrorMessage(caught));
    }
  }

  return (
    <DashboardShell>
      <main className="workspace-page">
        <PageHeader title="Run history" />
        {workflowId && (
          <p className="mt-3 text-sm text-secondary">
            Showing runs for the selected workflow.{" "}
            <Link href="/runs" className="text-accent-ink hover:underline">
              View all runs
            </Link>
          </p>
        )}

        {error && (
          <div className="mt-6 rounded-lg border border-danger-border bg-danger-soft p-4 text-sm text-danger">
            {error}
          </div>
        )}

        <section className="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Metric
            label="Success rate"
            value={
              metrics.successRate == null ? "--" : `${metrics.successRate}%`
            }
            detail={`${metrics.successful} succeeded`}
          />
          <Metric
            label="Failed runs"
            value={String(metrics.failed)}
            detail={`${metrics.unreadNotifications} unread alerts`}
            tone={metrics.failed ? "danger" : "default"}
          />
          <Metric
            label="Average duration"
            value={formatDuration(metrics.averageDurationMs)}
            detail={`p95 ${formatDuration(metrics.p95DurationMs)}`}
          />
          <Metric
            label="In progress"
            value={String(metrics.active)}
            detail={`${metrics.retryingSteps} steps retrying`}
          />
        </section>

        <section className="card mt-6 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-medium">Failure notifications</h2>
              <p className="text-xs text-subtle">
                Created when a run exhausts its retries.
              </p>
            </div>
            {metrics.unreadNotifications > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="rounded-lg border border-border-strong px-3 py-2 text-xs font-medium"
              >
                Mark all read
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <p className="mt-4 text-sm text-subtle">
              No failure notifications.
            </p>
          ) : (
            <div className="mt-4 grid gap-2 md:grid-cols-2">
              {notifications.map((notification) => (
                <Link
                  key={notification.id}
                  href={`/zap/${notification.zap.id}`}
                  className={`rounded-lg border p-3 ${notification.readAt ? "border-border bg-surface-muted" : "border-danger-border bg-danger-soft"}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-sm">{notification.title}</strong>
                    {!notification.readAt && (
                      <span
                        className="h-2 w-2 rounded-full bg-red-500"
                        aria-label="Unread"
                      />
                    )}
                  </div>
                  <p className="mt-1 text-xs text-secondary">
                    {notification.message}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="card mt-6 grid gap-3 p-4 md:grid-cols-5">
          <input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              resetPage();
            }}
            placeholder="Search workflow name"
            aria-label="Search runs"
            className="rounded-lg border border-border-strong px-3 py-2 text-sm"
          />
          <Select
            label="Filter runs by status"
            value={filter}
            onChange={(value) => {
              setFilter(value);
              resetPage();
            }}
            className="w-full"
            options={[
              { value: "", label: `All statuses (${totalRuns(summary)})` },
              ...statuses.map((status) => ({
                value: status,
                label: `${formatStatus(status)} (${summary[status] ?? 0})`,
              })),
            ]}
          />
          <input
            type="date"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
              resetPage();
            }}
            aria-label="Runs from date"
            className="rounded-lg border border-border-strong px-3 py-2 text-sm"
          />
          <input
            type="date"
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
              resetPage();
            }}
            aria-label="Runs to date"
            className="rounded-lg border border-border-strong px-3 py-2 text-sm"
          />
          <Select
            label="Sort runs"
            value={sort}
            onChange={(value) => {
              setSort(value as "newest" | "oldest");
              resetPage();
            }}
            className="w-full"
            options={[
              { value: "newest", label: "Newest first" },
              { value: "oldest", label: "Oldest first" },
            ]}
          />
        </section>

        {runs.length === 0 ? (
          <div className="card mt-8 p-12 text-center">
            <h2 className="text-xl font-medium">No matching runs</h2>
            <p className="mt-2 text-sm text-secondary">
              Adjust the filters or trigger a published workflow.
            </p>
          </div>
        ) : (
          <section className="mt-6 space-y-3">
            {runs.map((run) => (
              <article key={run.id} className="card overflow-hidden">
                <button
                  type="button"
                  onClick={() =>
                    setExpandedRun((current) =>
                      current === run.id ? null : run.id,
                    )
                  }
                  className="flex w-full flex-wrap items-center gap-3 p-5 text-left hover:bg-surface-muted"
                >
                  <RunStatus status={run.status} />
                  <span className="font-medium">
                    {run.zap?.name ?? "Workflow"}
                  </span>
                  <span className="font-mono text-xs text-secondary">
                    {run.id.slice(0, 8)}
                  </span>
                  <span className="text-xs text-subtle">
                    Version {run.workflowVersion?.version ?? "legacy"}
                  </span>
                  {run.replayOfId && (
                    <span className="rounded-full bg-accent-soft px-2 py-1 text-xs font-medium text-accent-ink">
                      Replay
                    </span>
                  )}
                  <span className="ml-auto text-xs text-subtle">
                    {new Date(run.createdAt).toLocaleString()} ·{" "}
                    {formatRunDuration(run)}
                  </span>
                </button>
                {expandedRun === run.id && (
                  <div className="border-t border-border bg-surface-muted p-5">
                    {run.lastError && (
                      <div className="mb-4 rounded-lg bg-danger-soft p-3 text-xs text-danger">
                        {run.lastError}
                      </div>
                    )}
                    <JsonPanel label="Trigger payload" value={run.metadata} />
                    <div className="mt-4 space-y-2">
                      {run.steps.map((step) => (
                        <details key={step.id} className="card p-3">
                          <summary className="cursor-pointer text-sm font-medium">
                            {step.sortingOrder + 1}. {step.actionType} -{" "}
                            {formatStatus(step.status)} ({step.attemptCount}/
                            {step.maxAttempts} attempts)
                          </summary>
                          <div className="mt-3 grid gap-3 md:grid-cols-2">
                            <JsonPanel
                              label="Input template"
                              value={step.input}
                            />
                            <JsonPanel label="Output" value={step.output} />
                          </div>
                          {step.attempts.length > 0 && (
                            <div className="mt-3 space-y-1 text-xs text-secondary">
                              {step.attempts.map((attempt) => (
                                <div
                                  key={attempt.id}
                                  className="flex flex-wrap gap-2"
                                >
                                  <strong>
                                    Attempt {attempt.attemptNumber}
                                  </strong>
                                  <span>{formatStatus(attempt.status)}</span>
                                  {attempt.errorMessage && (
                                    <span className="text-danger">
                                      {attempt.errorMessage}
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </details>
                      ))}
                    </div>
                    {run.zap && (
                      <Link
                        href={`/zap/${run.zap.id}`}
                        className="mt-4 inline-block text-xs font-medium text-accent-ink hover:underline"
                      >
                        Open workflow
                      </Link>
                    )}
                    {["FAILED", "DEAD_LETTER"].includes(run.status) &&
                      run.zap && (
                        <button
                          type="button"
                          onClick={() => replayRun(run)}
                          disabled={busyRun === run.id}
                          className="button button-primary ml-4 disabled:opacity-50"
                        >
                          {busyRun === run.id
                            ? "Replaying..."
                            : "Replay from saved snapshot"}
                        </button>
                      )}
                  </div>
                )}
              </article>
            ))}
          </section>
        )}

        <div className="mt-6 flex items-center justify-center gap-3">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((value) => value - 1)}
            className="rounded-lg border border-border-strong px-3 py-2 text-xs font-medium disabled:opacity-40"
          >
            Previous
          </button>
          <span className="text-xs text-secondary">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((value) => value + 1)}
            className="rounded-lg border border-border-strong px-3 py-2 text-xs font-medium disabled:opacity-40"
          >
            Next
          </button>
        </div>
      </main>
    </DashboardShell>
  );
}

function Metric({
  label,
  value,
  detail,
  tone = "default",
}: {
  label: string;
  value: string;
  detail: string;
  tone?: "default" | "danger";
}) {
  return (
    <div
      className={`rounded-lg border p-5 ${tone === "danger" ? "border-danger-border bg-danger-soft" : "border-border bg-surface"}`}
    >
      <p className="text-xs font-medium uppercase tracking-wider text-subtle">
        {label}
      </p>
      <p className="mt-2 text-3xl font-medium">{value}</p>
      <p className="mt-1 text-xs text-subtle">{detail}</p>
    </div>
  );
}
function totalRuns(summary: Record<string, number>) {
  return Object.values(summary).reduce((total, value) => total + value, 0);
}
function formatStatus(status: string) {
  return status
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/^./, (letter) => letter.toUpperCase());
}
function formatDuration(value: number | null) {
  if (value == null) return "--";
  if (value < 1000) return `${value} ms`;
  if (value < 60_000) return `${(value / 1000).toFixed(1)} s`;
  return `${(value / 60_000).toFixed(1)} min`;
}
function formatRunDuration(run: WorkflowRun) {
  if (!run.startedAt) return "not started";
  return run.completedAt
    ? formatDuration(
        new Date(run.completedAt).getTime() - new Date(run.startedAt).getTime(),
      )
    : "running";
}
function RunStatus({ status }: { status: WorkflowRun["status"] }) {
  const styles: Record<WorkflowRun["status"], string> = {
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
      {formatStatus(status)}
    </span>
  );
}
function JsonPanel({ label, value }: { label: string; value: unknown }) {
  const signature =
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    typeof (value as { signature?: unknown }).signature === "string"
      ? (value as { signature: string }).signature
      : null;
  return (
    <div>
      <div className="mb-1 text-xs font-medium uppercase tracking-wider text-subtle">
        {label}
      </div>
      <pre className="max-h-44 overflow-auto rounded-lg bg-surface-muted p-3 font-mono text-xs text-secondary">
        {value == null ? "--" : JSON.stringify(value, null, 2)}
      </pre>
      {signature && (
        <a
          href={`https://explorer.solana.com/tx/${encodeURIComponent(signature)}?cluster=devnet`}
          target="_blank"
          rel="noreferrer"
          className="mt-2 inline-block text-xs font-medium text-accent-ink hover:underline"
        >
          View transfer on Solana Explorer
        </a>
      )}
    </div>
  );
}
