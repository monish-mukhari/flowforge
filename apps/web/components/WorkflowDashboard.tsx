"use client";

import { ActivityTrend } from "./ActivityTrend";
import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "./PageHeader";
import { DashboardShell } from "./DashboardShell";
import { Icon, type IconName } from "./Icon";
import { Select } from "./Select";
import { AppIconStrip } from "./AppIconStrip";
import { AppIcon } from "./AppIcon";
import { Tooltip } from "./Tooltip";
import {
  WorkflowRowActions,
  type WorkflowActionHandlers,
} from "./WorkflowRowActions";
import { RenameWorkflowDialog } from "./RenameWorkflowDialog";
import { CreateWorkflowMenu } from "./CreateWorkflowMenu";
import { TemplateDialog } from "./TemplateDialog";
import { api, getErrorMessage } from "../lib/api";
import type { Zap } from "../lib/types";
import { HOOKS_URL } from "../app/config";

type StatusFilter = "ALL" | Zap["status"];

export function WorkflowDashboard({
  favoritesOnly = false,
}: {
  favoritesOnly?: boolean;
}) {
  const [zaps, setZaps] = useState<Zap[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [togglingIds, setTogglingIds] = useState<Set<string>>(new Set());
  const [pendingDelete, setPendingDelete] = useState<Zap | null>(null);
  const [pendingRename, setPendingRename] = useState<Zap | null>(null);
  const [pendingTemplate, setPendingTemplate] = useState<Zap | null>(null);
  const [workingIds, setWorkingIds] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const router = useRouter();

  useEffect(() => {
    let active = true;
    async function load() {
      const workflows: Zap[] = [];
      let page = 1;
      let totalPages = 1;
      do {
        const response = await api.get("/api/v1/zap", {
          params: {
            page,
            pageSize: 100,
            ...(favoritesOnly ? { favorite: "true" } : {}),
          },
        });
        workflows.push(...response.data.zaps);
        totalPages = response.data.pagination?.totalPages ?? 1;
        page++;
      } while (active && page <= totalPages);
      if (active) setZaps(workflows);
    }
    void load()
      .catch((caught) => {
        if (caught.response?.status === 401) router.replace("/login");
        else if (active) setError(getErrorMessage(caught));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [router, favoritesOnly]);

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
        `${zap.name} ${zap.description ?? ""} ${zap.folder ?? ""} ${zap.tags?.join(" ") ?? ""} ${zap.trigger?.type.name ?? ""}`.toLowerCase();
      return (
        matchesStatus &&
        (!favoritesOnly || zap.isFavorite) &&
        (!normalizedQuery || searchable.includes(normalizedQuery))
      );
    });
  }, [query, statusFilter, zaps, favoritesOnly]);

  function updateWorkflow(zap: Zap) {
    setZaps((current) =>
      current.map((item) =>
        item.id === zap.id
          ? {
              ...item,
              ...zap,
              accessRole: item.accessRole,
              activation: item.activation,
              isFavorite: item.isFavorite,
            }
          : item,
      ),
    );
  }

  async function runAction(zap: Zap, action: () => Promise<void>) {
    if (workingIds.has(zap.id)) return;
    setWorkingIds((current) => new Set(current).add(zap.id));
    setError("");
    try {
      await action();
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setWorkingIds((current) => {
        const next = new Set(current);
        next.delete(zap.id);
        return next;
      });
    }
  }

  const actionHandlers: WorkflowActionHandlers = {
    onTemplate: setPendingTemplate,
    onFavorite: (zap) =>
      void runAction(zap, async () => {
        const response = await api.put(`/api/v1/zap/${zap.id}/favorite`, {
          favorite: !zap.isFavorite,
        });
        setZaps((current) =>
          current
            .map((item) =>
              item.id === zap.id
                ? { ...item, isFavorite: response.data.isFavorite }
                : item,
            )
            .filter((item) => !favoritesOnly || item.isFavorite),
        );
      }),
    onRename: setPendingRename,
    onDuplicate: (zap) =>
      void runAction(zap, async () => {
        const response = await api.post(`/api/v1/zap/${zap.id}/duplicate`);
        if (favoritesOnly) {
          router.push(`/zap/${response.data.zapId}`);
          return;
        }
        setZaps((current) => [
          {
            ...response.data.zap,
            accessRole: "OWNER",
            activation: zap.activation,
            isFavorite: false,
          },
          ...current,
        ]);
      }),
    onExport: (zap) =>
      void runAction(zap, async () => {
        const response = await api.get(`/api/v1/zap/${zap.id}/export`);
        const url = URL.createObjectURL(
          new Blob([JSON.stringify(response.data, null, 2)], {
            type: "application/json",
          }),
        );
        const link = document.createElement("a");
        link.href = url;
        link.download = `${zap.name.replace(/[^a-z0-9_-]+/gi, "-") || "workflow"}.json`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }),
    onCopy: (zap) => void copyHook(zap),
    onDelete: setPendingDelete,
  };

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

  async function toggleWorkflow(zap: Zap) {
    if (togglingIds.has(zap.id)) return;
    if (zap.status !== "PUBLISHED" && !zap.activation?.ready) {
      setError(
        `Unable to turn on “${zap.name}”. ${zap.activation?.reason ?? "Complete the workflow configuration first."}`,
      );
      return;
    }
    setTogglingIds((current) => new Set(current).add(zap.id));
    setError("");
    try {
      const action =
        zap.status === "PUBLISHED"
          ? "pause"
          : zap.status === "PAUSED"
            ? "resume"
            : "publish";
      const response = await api.post(`/api/v1/zap/${zap.id}/${action}`);
      setZaps((current) =>
        current.map((item) =>
          item.id === zap.id
            ? {
                ...item,
                ...response.data.zap,
                accessRole: item.accessRole,
                activation: item.activation,
              }
            : item,
        ),
      );
    } catch (caught) {
      setError(
        `Unable to turn ${zap.status === "PUBLISHED" ? "off" : "on"} “${zap.name}”. ${getErrorMessage(caught)}`,
      );
    } finally {
      setTogglingIds((current) => {
        const next = new Set(current);
        next.delete(zap.id);
        return next;
      });
    }
  }

  return (
    <DashboardShell>
      <main className="workspace-page dashboard-home">
        <PageHeader
          title={favoritesOnly ? "Favorites" : "Your workflows"}
          actions={
            <div className="flex flex-wrap gap-2">
              <a className="button button-secondary" href="/operations">
                Operations
              </a>
              <CreateWorkflowMenu />
            </div>
          }
        />

        {error && (
          <div
            role="alert"
            className="mt-6 flex items-start justify-between gap-4 rounded-lg border border-danger-border bg-danger-soft px-4 py-3 text-sm text-danger"
          >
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

        {!loading && !favoritesOnly && (
          <ActivityTrend firstRun={!zaps.length} />
        )}
        <div className="mt-6">
          <section className="card overflow-hidden">
            <div className="border-b border-border p-4 sm:p-5">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <nav
                    aria-label="Workflow views"
                    className="workflow-view-tabs flex items-center gap-5"
                  >
                    <Link
                      href="/dashboard"
                      aria-current={!favoritesOnly ? "page" : undefined}
                      className={`text-sm font-medium ${!favoritesOnly ? "text-foreground" : "text-secondary hover:text-foreground"}`}
                    >
                      All workflows
                    </Link>
                    <Link
                      href="/favorites"
                      aria-current={favoritesOnly ? "page" : undefined}
                      className={`inline-flex items-center gap-1.5 text-sm font-medium ${favoritesOnly ? "text-foreground" : "text-secondary hover:text-foreground"}`}
                    >
                      <Icon name="star" size={15} />
                      Favorites
                    </Link>
                  </nav>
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
            {!loading &&
              zaps.length === 0 &&
              (favoritesOnly ? <FavoritesEmptyState /> : <EmptyState />)}

            {!loading && zaps.length > 0 && visibleZaps.length === 0 && (
              <div className="px-6 py-16 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-surface-strong text-xl">
                  <Icon name="search" size={20} />
                </div>
                <h3 className="mt-4 font-medium">No matching workflows</h3>
                <p className="mt-2 text-sm text-secondary">
                  {favoritesOnly && !query && statusFilter === "ALL"
                    ? "Star a workflow to keep it in Favorites."
                    : "Try another search or status filter."}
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
                  workingIds={workingIds}
                  actionHandlers={actionHandlers}
                  togglingIds={togglingIds}
                  onToggle={(zap) => void toggleWorkflow(zap)}
                />
                <div className="grid gap-3 p-4 xl:hidden">
                  {visibleZaps.map((zap) => (
                    <WorkflowCard
                      key={zap.id}
                      zap={zap}
                      copied={copied === zap.id}
                      deleting={deletingId === zap.id}
                      working={workingIds.has(zap.id)}
                      actionHandlers={actionHandlers}
                      toggling={togglingIds.has(zap.id)}
                      onToggle={() => void toggleWorkflow(zap)}
                      onCopy={() => void copyHook(zap)}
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
      {pendingRename && (
        <RenameWorkflowDialog
          key={pendingRename.id}
          zap={pendingRename}
          onCancel={() => setPendingRename(null)}
          onSave={async (name) => {
            const response = await api.patch(
              `/api/v1/zap/${pendingRename.id}`,
              { name },
            );
            updateWorkflow(response.data.zap);
            setPendingRename(null);
          }}
        />
      )}
      {pendingTemplate && (
        <TemplateDialog
          kind="create"
          name={pendingTemplate.name}
          description={pendingTemplate.description}
          onClose={() => setPendingTemplate(null)}
          onSubmit={async (details) => {
            await api.post(
              `/api/v1/zap/${pendingTemplate.id}/template`,
              details,
            );
            router.push("/templates");
          }}
        />
      )}
    </DashboardShell>
  );
}

function WorkflowTable({
  zaps,
  copied,
  deletingId,
  workingIds,
  actionHandlers,
  togglingIds,
  onToggle,
}: {
  zaps: Zap[];
  copied: string | null;
  deletingId: string | null;
  workingIds: Set<string>;
  actionHandlers: WorkflowActionHandlers;
  togglingIds: Set<string>;
  onToggle: (zap: Zap) => void;
}) {
  return (
    <div className="relative hidden overflow-x-auto xl:block">
      <table className="workflow-table table-fixed">
        <caption className="sr-only">
          Your workflows, their status, connected apps, and last update
        </caption>
        <colgroup>
          <col style={{ width: "30%" }} />
          <col style={{ width: "12%" }} />
          <col style={{ width: "15%" }} />
          <col style={{ width: "16%" }} />
          <col style={{ width: "15%" }} />
          <col style={{ width: "12%" }} />
        </colgroup>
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
                <Link
                  href={`/zap/${zap.id}`}
                  className="workflow-name w-full min-w-0 max-w-full"
                  title={zap.name}
                >
                  <Icon
                    name="workflow"
                    size={17}
                    className="shrink-0 text-accent-ink"
                  />
                  <span className="min-w-0 truncate">
                    {zap.name}
                    {zap.folder || zap.tags?.length ? (
                      <small className="block truncate text-secondary">
                        {[zap.folder, ...(zap.tags ?? []).map((t) => "#" + t)]
                          .filter(Boolean)
                          .join(" / ")}
                      </small>
                    ) : null}
                  </span>
                </Link>
              </td>
              <td>
                <WorkflowToggle
                  zap={zap}
                  busy={
                    togglingIds.has(zap.id) ||
                    workingIds.has(zap.id) ||
                    deletingId === zap.id
                  }
                  onToggle={() => onToggle(zap)}
                />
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
              <td className="truncate text-secondary">
                {zap.trigger?.type.name || "Not configured"}
              </td>
              <td className="whitespace-nowrap text-secondary">
                {formatDate(zap.updatedAt)}
              </td>
              <td>
                <WorkflowRowActions
                  zap={zap}
                  handlers={actionHandlers}
                  copied={copied === zap.id}
                  busy={
                    deletingId === zap.id ||
                    workingIds.has(zap.id) ||
                    togglingIds.has(zap.id)
                  }
                />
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
  working,
  actionHandlers,
  toggling,
  onToggle,
  onCopy,
}: {
  zap: Zap;
  copied: boolean;
  deleting: boolean;
  working: boolean;
  actionHandlers: WorkflowActionHandlers;
  toggling: boolean;
  onToggle: () => void;
  onCopy: () => void;
}) {
  const isWebhook = zap.trigger?.type.id === "webhook";

  return (
    <article className="card group flex min-h-64 min-w-0 flex-col p-5 transition hover:border-border-strong">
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
        <WorkflowToggle
          zap={zap}
          busy={toggling || working || deleting}
          onToggle={onToggle}
        />
      </div>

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
        <WorkflowRowActions
          zap={zap}
          handlers={actionHandlers}
          copied={copied}
          busy={deleting || working || toggling}
        />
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

function FavoritesEmptyState() {
  return (
    <div className="px-6 py-16 text-center">
      <Icon name="star" size={28} className="mx-auto text-subtle" />
      <h3 className="mt-4 text-lg font-medium">No favorite workflows yet</h3>
      <p className="mt-2 text-sm text-secondary">
        Star a workflow to find it here quickly.
      </p>
      <Link href="/dashboard" className="button button-secondary mt-5">
        Browse workflows
      </Link>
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
  const dialog = useRef<HTMLDivElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    cancelButton.current?.focus();
    return () => {
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div
      ref={dialog}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-workflow-title"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !deleting) {
          event.preventDefault();
          onCancel();
        }
        if (event.key === "Tab") {
          const controls = Array.from(
            dialog.current?.querySelectorAll<HTMLButtonElement>(
              "button:not(:disabled)",
            ) ?? [],
          );
          const first = controls[0],
            last = controls[controls.length - 1];
          if (!controls.length) event.preventDefault();
          else if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }
      }}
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
            ref={cancelButton}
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

function WorkflowToggle({
  zap,
  busy,
  onToggle,
}: {
  zap: Zap;
  busy: boolean;
  onToggle: () => void;
}) {
  const descriptionId = useId();
  const on = zap.status === "PUBLISHED";
  const canEdit = ["OWNER", "ADMIN", "EDITOR"].includes(
    zap.accessRole ?? "VIEWER",
  );
  const unavailable = busy || !canEdit || zap.status === "ARCHIVED";
  const incomplete = !on && !zap.activation?.ready;
  const reason = busy
    ? "Updating workflow status…"
    : !canEdit
      ? "You do not have permission to change this workflow's status."
      : zap.status === "ARCHIVED"
        ? "Archived workflows cannot be turned on."
        : incomplete
          ? `Workflow is incomplete and cannot be turned on. ${zap.activation?.reason ?? "Complete the workflow configuration first."}`
          : `Turn ${on ? "off" : "on"} ${zap.name}`;

  return (
    <div className="relative inline-flex w-16 shrink-0 items-center gap-2">
      <Tooltip label={reason}>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={`Turn ${on ? "off" : "on"} ${zap.name}`}
          aria-describedby={descriptionId}
          aria-disabled={unavailable || incomplete}
          aria-busy={busy}
          disabled={unavailable}
          onClick={onToggle}
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 ${on ? "bg-success" : "bg-border-strong"} ${unavailable || incomplete ? "opacity-60" : ""} ${busy ? "animate-pulse" : ""}`}
        >
          <span
            className={`h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${on ? "translate-x-[18px]" : "translate-x-0.5"}`}
          />
        </button>
      </Tooltip>
      <span className="w-6 text-xs text-secondary" aria-live="polite">
        {on ? "On" : "Off"}
      </span>
      <span id={descriptionId} className="sr-only">
        {reason}
      </span>
    </div>
  );
}
