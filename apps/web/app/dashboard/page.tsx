"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "../../components/PageHeader";
import { DashboardShell } from "../../components/DashboardShell";
import { Icon, type IconName } from "../../components/Icon";
import { Select } from "../../components/Select";
import { AppIconStrip } from "../../components/AppIconStrip";
import { AppIcon } from "../../components/AppIcon";
import { api, getErrorMessage } from "../../lib/api";
import type { Zap } from "../../lib/types";
import { HOOKS_URL } from "../config";

type StatusFilter = "ALL" | Zap["status"];

export default function Dashboard() {
  const [zaps, setZaps] = useState<Zap[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Zap | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const router = useRouter();

  useEffect(() => {
    api
      .get("/api/v1/zap")
      .then((response) => setZaps(response.data.zaps))
      .catch((caught) => {
        if (caught.response?.status === 401) router.replace("/login");
        else setError(getErrorMessage(caught));
      })
      .finally(() => setLoading(false));
  }, [router]);

  const summary = useMemo(
    () => ({
      total: zaps.length,
      published: zaps.filter((zap) => zap.status === "PUBLISHED").length,
      drafts: zaps.filter((zap) => zap.status === "DRAFT").length,
      actions: zaps.reduce((count, zap) => count + zap.actions.length, 0),
    }),
    [zaps],
  );

  const visibleZaps = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return zaps.filter((zap) => {
      const matchesStatus =
        statusFilter === "ALL" || zap.status === statusFilter;
      const searchable =
        `${zap.name} ${zap.description ?? ""} ${zap.trigger?.type.name ?? ""}`.toLowerCase();
      return (
        matchesStatus &&
        (!normalizedQuery || searchable.includes(normalizedQuery))
      );
    });
  }, [query, statusFilter, zaps]);

  async function copyHook(zap: Zap) {
    try {
      await navigator.clipboard.writeText(webhookUrl(zap));
      setCopied(zap.id);
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      setError("Could not copy the webhook URL. Please copy it manually.");
    }
  }

  async function deleteWorkflow(zap: Zap) {
    setDeletingId(zap.id);
    setError("");
    try {
      await api.delete(`/api/v1/zap/${zap.id}`);
      setZaps((current) => current.filter((item) => item.id !== zap.id));
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setDeletingId(null);
      setPendingDelete(null);
    }
  }

  return (
    <DashboardShell>
      <main className="workspace-page dashboard-home">
        <PageHeader
          title="Your workflows"
          actions={
            <Link
              href="/zap/create"
              className="button button-primary gap-2 text-sm"
            >
              <Icon name="plus" size={16} />
              Create workflow
            </Link>
          }
        />

        {error && (
          <div className="mt-6 flex items-start justify-between gap-4 rounded-lg border border-danger-border bg-danger-soft px-4 py-3 text-sm text-danger">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError("")}
              className="font-medium"
              aria-label="Dismiss error"
            >
              ×
            </button>
          </div>
        )}

        <section
          className="mt-7 grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2 lg:grid-cols-4"
          aria-label="Workflow summary"
        >
          {loading ? (
            [1, 2, 3, 4].map((item) => (
              <div key={item} className="h-20 animate-pulse bg-surface" />
            ))
          ) : (
            <>
              <StatCard
                value={summary.total}
                label="Total workflows"
                icon="workflow"
              />
              <StatCard
                value={summary.published}
                label="Published"
                icon="published"
                accent
              />
              <StatCard value={summary.drafts} label="Drafts" icon="draft" />
              <StatCard
                value={summary.actions}
                label="Configured actions"
                icon="action"
              />
            </>
          )}
        </section>

        <div className="mt-6">
          <section className="card overflow-hidden">
            <div className="border-b border-border p-4 sm:p-5">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <h2 className="text-lg font-medium">All workflows</h2>
                  <p className="mt-1 text-xs text-subtle">
                    {loading
                      ? "Loading your workspace…"
                      : `${visibleZaps.length} of ${zaps.length} shown`}
                  </p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <label className="relative block">
                    <span className="sr-only">Search workflows</span>
                    <Icon
                      name="search"
                      size={16}
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle"
                    />
                    <input
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="Search workflows"
                      className="h-10 w-full rounded-lg border border-border-strong bg-surface-muted pl-9 pr-3 text-sm outline-none transition placeholder:text-subtle focus:border-accent focus:bg-surface sm:w-56"
                    />
                  </label>
                  <label>
                    <span className="sr-only">Filter by status</span>
                    <Select
                      label="Filter by status"
                      value={statusFilter}
                      onChange={(value) =>
                        setStatusFilter(value as StatusFilter)
                      }
                      className="w-full sm:w-40"
                      options={[
                        { value: "ALL", label: "All statuses" },
                        { value: "PUBLISHED", label: "Published" },
                        { value: "DRAFT", label: "Draft" },
                        { value: "PAUSED", label: "Paused" },
                        { value: "ARCHIVED", label: "Archived" },
                      ]}
                    />
                  </label>
                </div>
              </div>
            </div>

            {loading && <WorkflowSkeleton />}
            {!loading && zaps.length === 0 && <EmptyState />}

            {!loading && zaps.length > 0 && visibleZaps.length === 0 && (
              <div className="px-6 py-16 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-surface-strong text-xl">
                  <Icon name="search" size={20} />
                </div>
                <h3 className="mt-4 font-medium">No matching workflows</h3>
                <p className="mt-2 text-sm text-secondary">
                  Try another search or status filter.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setStatusFilter("ALL");
                  }}
                  className="mt-5 text-sm font-medium text-accent-ink hover:underline"
                >
                  Clear filters
                </button>
              </div>
            )}

            {!loading && visibleZaps.length > 0 && (
              <>
                <WorkflowTable
                  zaps={visibleZaps}
                  copied={copied}
                  deletingId={deletingId}
                  onCopy={(zap) => void copyHook(zap)}
                  onDelete={setPendingDelete}
                />
                <div className="grid gap-3 p-4 xl:hidden">
                  {visibleZaps.map((zap) => (
                    <WorkflowCard
                      key={zap.id}
                      zap={zap}
                      copied={copied === zap.id}
                      deleting={deletingId === zap.id}
                      onCopy={() => void copyHook(zap)}
                      onDelete={() => setPendingDelete(zap)}
                    />
                  ))}
                </div>
              </>
            )}
          </section>
        </div>
      </main>

      {pendingDelete && (
        <DeleteDialog
          zap={pendingDelete}
          deleting={deletingId !== null}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => void deleteWorkflow(pendingDelete)}
        />
      )}
    </DashboardShell>
  );
}

function WorkflowTable({
  zaps,
  copied,
  deletingId,
  onCopy,
  onDelete,
}: {
  zaps: Zap[];
  copied: string | null;
  deletingId: string | null;
  onCopy: (zap: Zap) => void;
  onDelete: (zap: Zap) => void;
}) {
  return (
    <div className="relative hidden overflow-x-auto xl:block">
      <table className="workflow-table">
        <caption className="sr-only">
          Your workflows, their status, connected apps, and last update
        </caption>
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Status</th>
            <th scope="col">Apps</th>
            <th scope="col">Trigger</th>
            <th scope="col">Last updated</th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {zaps.map((zap) => (
            <tr key={zap.id}>
              <td>
                <Link href={`/zap/${zap.id}`} className="workflow-name">
                  <Icon name="workflow" size={17} className="text-accent-ink" />
                  <span className="truncate">{zap.name}</span>
                </Link>
                {zap.description && (
                  <p className="mt-1 max-w-64 truncate pl-6 text-xs text-secondary">
                    {zap.description}
                  </p>
                )}
              </td>
              <td>
                <span className={`status-label ${statusStyle(zap.status)}`}>
                  {zap.status.toLowerCase()}
                </span>
              </td>
              <td>
                <AppIconStrip
                  apps={[
                    ...(zap.trigger ? [zap.trigger.type] : []),
                    ...zap.actions.map((action) => action.type),
                  ]}
                  limit={3}
                />
              </td>
              <td className="text-secondary">
                {zap.trigger?.type.name || "Not configured"}
              </td>
              <td className="whitespace-nowrap text-secondary">
                {formatDate(zap.updatedAt)}
              </td>
              <td>
                <div className="flex items-center justify-end gap-1">
                  {zap.trigger?.type.id === "webhook" && (
                    <button
                      type="button"
                      className="table-icon-button"
                      onClick={() => onCopy(zap)}
                      aria-label={`Copy webhook URL for ${zap.name}`}
                      title={copied === zap.id ? "Copied" : "Copy webhook URL"}
                    >
                      <Icon
                        name={copied === zap.id ? "check" : "copy"}
                        size={16}
                      />
                    </button>
                  )}
                  {(zap.accessRole === "OWNER" ||
                    zap.accessRole === "ADMIN") && (
                    <button
                      type="button"
                      className="table-icon-button text-danger"
                      disabled={deletingId === zap.id}
                      onClick={() => onDelete(zap)}
                      aria-label={`Delete ${zap.name}`}
                    >
                      <Icon name="trash" size={16} />
                    </button>
                  )}
                  <Link
                    href={`/zap/${zap.id}`}
                    className="button button-secondary"
                  >
                    Open
                  </Link>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function WorkflowCard({
  zap,
  copied,
  deleting,
  onCopy,
  onDelete,
}: {
  zap: Zap;
  copied: boolean;
  deleting: boolean;
  onCopy: () => void;
  onDelete: () => void;
}) {
  const isWebhook = zap.trigger?.type.id === "webhook";
  const canDelete = zap.accessRole === "OWNER" || zap.accessRole === "ADMIN";

  return (
    <article className="card group flex min-h-64 flex-col p-5 transition hover:border-border-strong">
      <div className="flex items-start justify-between gap-3">
        <Link href={`/zap/${zap.id}`} className="min-w-0 flex-1">
          <div className="flex items-center gap-3">
            <AppIcon app={zap.trigger?.type} />
            <div className="min-w-0">
              <h3 className="truncate font-medium tracking-[-0.015em] group-hover:text-accent-ink">
                {zap.name}
              </h3>
              <p className="mt-0.5 truncate text-xs text-subtle">
                {zap.trigger?.type.name ?? "No trigger"} · {zap.actions.length}{" "}
                {zap.actions.length === 1 ? "action" : "actions"}
              </p>
            </div>
          </div>
        </Link>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium uppercase tracking-wide ${statusStyle(zap.status)}`}
        >
          {zap.status}
        </span>
      </div>

      <p className="mt-4 line-clamp-2 min-h-10 text-sm leading-5 text-secondary">
        {zap.description || "No description added yet."}
      </p>

      <div className="mt-4 flex min-h-10 items-center">
        <AppIconStrip
          apps={[
            ...(zap.trigger ? [zap.trigger.type] : []),
            ...zap.actions.map((action) => action.type),
          ]}
        />
      </div>

      <div className="mt-4 rounded-lg border border-surface-strong bg-surface-muted p-3">
        {isWebhook ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium uppercase tracking-wide text-subtle">
                Webhook endpoint
              </span>
              <button
                type="button"
                onClick={onCopy}
                className="text-xs font-medium text-accent-ink hover:underline"
              >
                {copied ? "Copied" : "Copy URL"}
              </button>
            </div>
            <p className="mt-1 truncate font-mono text-xs text-secondary">
              {webhookUrl(zap)}
            </p>
          </>
        ) : (
          <div className="flex items-center justify-between gap-4">
            <div>
              <span className="text-xs font-medium uppercase tracking-wide text-subtle">
                Trigger
              </span>
              <p className="mt-1 text-xs font-medium">
                {triggerDescription(zap)}
              </p>
            </div>
            <AppIcon app={zap.trigger?.type} size="sm" />
          </div>
        )}
      </div>

      <div className="mt-auto flex items-center justify-between gap-3 pt-4">
        <span className="truncate text-xs text-subtle">
          Updated {formatDate(zap.updatedAt)}
        </span>
        <div className="flex items-center gap-1">
          {canDelete && (
            <button
              type="button"
              onClick={onDelete}
              disabled={deleting}
              className="rounded-lg px-2.5 py-2 text-xs font-medium text-danger transition hover:bg-danger-soft hover:text-danger disabled:opacity-50"
            >
              {deleting ? "Deleting…" : "Delete"}
            </button>
          )}
          <Link href={`/zap/${zap.id}`} className="button button-primary">
            Open
          </Link>
        </div>
      </div>
    </article>
  );
}

function StatCard({
  value,
  label,
  icon,
  accent = false,
}: {
  value: number;
  label: string;
  icon: "workflow" | "published" | "draft" | "action";
  accent?: boolean;
}) {
  return (
    <div className="metric-cell">
      <div className="metric-label">
        <span className={accent ? "text-success" : "text-secondary"}>
          <Icon name={icon} size={16} />
        </span>
        <span>{label}</span>
      </div>
      <div className="metric-value">{value}</div>
    </div>
  );
}

function WorkflowSkeleton() {
  return (
    <div className="grid gap-4 bg-surface-muted p-4 sm:p-5 lg:grid-cols-2">
      {[1, 2, 3, 4].map((item) => (
        <div key={item} className="card h-64 animate-pulse p-5">
          <div className="h-10 w-3/5 rounded-lg bg-surface-strong" />
          <div className="mt-5 h-4 w-full rounded bg-surface-strong" />
          <div className="mt-2 h-4 w-2/3 rounded bg-surface-strong" />
          <div className="mt-8 h-16 rounded-lg bg-surface-strong" />
        </div>
      ))}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="px-6 py-16 text-center sm:py-20">
      <div className="mx-auto flex h-12 w-12 items-center justify-center border border-border text-secondary">
        <DashboardIcon name="spark" />
      </div>
      <h3 className="mt-5 text-xl font-medium">Create your first workflow</h3>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-secondary">
        Start with a webhook, schedule, or polling trigger and connect the apps
        you need.
      </p>
      <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
        <Link href="/zap/create" className="button button-primary text-sm">
          Build from scratch
        </Link>
        <Link href="/templates" className="button button-secondary">
          Browse templates
        </Link>
      </div>
    </div>
  );
}

function DeleteDialog({
  zap,
  deleting,
  onCancel,
  onConfirm,
}: {
  zap: Zap;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-workflow-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !deleting) onCancel();
      }}
    >
      <div className="card w-full max-w-md p-6 shadow-2xl">
        <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-danger-soft text-danger">
          <DashboardIcon name="trash" />
        </div>
        <h2 id="delete-workflow-title" className="mt-5 text-xl font-medium">
          Delete workflow?
        </h2>
        <p className="mt-2 text-sm leading-6 text-secondary">
          This permanently deletes{" "}
          <strong className="text-foreground">{zap.name}</strong> and its run
          history. This cannot be undone.
        </p>
        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={deleting}
            className="rounded-lg border border-border-strong px-4 py-2.5 text-sm font-medium hover:bg-background disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={deleting}
            className="button button-danger text-sm disabled:opacity-50"
          >
            {deleting ? "Deleting…" : "Delete workflow"}
          </button>
        </div>
      </div>
    </div>
  );
}

function DashboardIcon({ name }: { name: IconName }) {
  return <Icon name={name} size={18} />;
}

function webhookUrl(zap: Zap) {
  return `${HOOKS_URL}/${zap.id}/${zap.webhookToken}`;
}

function triggerDescription(zap: Zap) {
  const metadata = zap.trigger?.metadata ?? {};
  const seconds = Number(metadata.intervalSeconds ?? 60);
  if (zap.trigger?.type.id === "schedule")
    return `Runs every ${formatInterval(seconds)}`;
  if (zap.trigger?.type.id === "polling")
    return `Checks for changes every ${formatInterval(seconds)}`;
  return zap.trigger?.type.name ?? "Trigger not configured";
}

function formatInterval(seconds: number) {
  if (seconds >= 3600 && seconds % 3600 === 0)
    return `${seconds / 3600} ${seconds === 3600 ? "hour" : "hours"}`;
  if (seconds >= 60 && seconds % 60 === 0)
    return `${seconds / 60} ${seconds === 60 ? "minute" : "minutes"}`;
  return `${seconds} seconds`;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year:
      new Date(value).getFullYear() === new Date().getFullYear()
        ? undefined
        : "numeric",
  }).format(new Date(value));
}

function statusStyle(status: Zap["status"]) {
  if (status === "PUBLISHED") return "bg-success-soft text-success";
  if (status === "PAUSED") return "bg-warning-soft text-warning";
  if (status === "ARCHIVED") return "bg-surface-strong text-secondary";
  return "bg-accent-soft text-accent-ink";
}
