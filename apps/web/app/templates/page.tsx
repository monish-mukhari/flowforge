"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "../../components/PageHeader";
import { DashboardShell } from "../../components/DashboardShell";
import { AppIconStrip } from "../../components/AppIconStrip";
import { Icon } from "../../components/Icon";
import { Tooltip } from "../../components/Tooltip";
import { TemplateDialog } from "../../components/TemplateDialog";
import { starterTemplates } from "../../lib/templates";
import { api, getErrorMessage } from "../../lib/api";
import type { CustomTemplate } from "../../lib/types";
import { RequireSession } from "../../components/RequireSession";

export default function TemplatesPage() {
  return (
    <RequireSession>
      <TemplatesContent />
    </RequireSession>
  );
}

function TemplatesContent() {
  const router = useRouter();
  const [usingTemplate, setUsingTemplate] = useState<string | null>(null);
  const [templates, setTemplates] = useState<CustomTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<"all" | "custom" | "starter">("all");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<{
    template: CustomTemplate;
    kind: "edit" | "delete";
  } | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void api
      .get("/api/v1/templates")
      .then((response) => {
        if (active) setTemplates(response.data.templates);
      })
      .catch((caught) => {
        if (active) setError(getErrorMessage(caught));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  const cards = [
    ...templates.map((template) => ({
      ...template,
      trigger: template.definition.trigger,
      actions: template.definition.actions,
      custom: true,
    })),
    ...starterTemplates.map((template) => ({ ...template, custom: false })),
  ].filter(
    (template) =>
      (view === "all" || (view === "custom") === template.custom) &&
      `${template.name} ${template.description ?? ""}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );

  return (
    <DashboardShell>
      <main className="workspace-page">
        <PageHeader
          title="Templates"
          actions={
            <Link href="/dashboard" className="button button-secondary text-sm">
              Create from a workflow
            </Link>
          }
        />
        <p className="mt-2 text-sm text-secondary">
          Start with a ready-made workflow or reuse one of your own. Custom
          templates are private to your account.
        </p>
        <div className="mt-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div
            role="group"
            aria-label="Template categories"
            className="flex flex-wrap gap-1"
          >
            {(
              [
                { value: "all", label: "All templates" },
                { value: "custom", label: "My templates" },
                { value: "starter", label: "Starters" },
              ] as const
            ).map((item) => (
              <button
                key={item.value}
                type="button"
                aria-pressed={view === item.value}
                onClick={() => setView(item.value)}
                className={`rounded border px-3 py-2 text-sm font-medium transition ${view === item.value ? "border-accent-border bg-accent-soft text-accent-ink" : "border-transparent text-secondary hover:bg-surface-muted hover:text-foreground"}`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <label className="relative block">
            <span className="sr-only">Search templates</span>
            <Icon
              name="search"
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle"
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search templates"
              className="h-10 w-full rounded border border-border-strong bg-surface pl-9 pr-3 text-sm outline-none focus:border-accent sm:w-64"
            />
          </label>
        </div>
        {error && (
          <div
            role="alert"
            className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded border border-danger-border bg-danger-soft p-4 text-sm text-danger"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setAttempt((value) => value + 1)}
              className="font-medium underline"
            >
              Try again
            </button>
          </div>
        )}
        {loading && view !== "starter" && (
          <p role="status" className="mt-5 text-sm text-secondary">
            Loading your templates…
          </p>
        )}
        <div className="mt-6 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {cards.map((template) => (
            <article
              key={template.id}
              className="card group flex min-h-[340px] min-w-0 flex-col overflow-hidden transition duration-200 card-interactive"
              aria-label={template.name}
            >
              <div className="flex h-24 items-center justify-between gap-3 bg-accent-soft px-6">
                <span className="rounded-full border border-border-strong bg-surface/75 px-3 py-1 text-xs font-medium uppercase tracking-[0.1em] text-secondary">
                  {template.custom ? "Custom" : "Starter"}
                </span>
                <AppIconStrip
                  apps={[
                    { id: template.trigger },
                    ...template.actions.map((action) => ({ id: action.id })),
                  ]}
                />
              </div>
              <div className="flex min-w-0 flex-1 flex-col p-6">
                <h2 className="break-words text-xl font-medium tracking-[-0.025em]">
                  {template.name}
                </h2>
                <p className="mt-2 break-words text-sm leading-6 text-secondary">
                  {template.description ||
                    "Your saved workflow, ready to reuse."}
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  {[
                    ...new Set([
                      template.trigger,
                      ...template.actions.map((action) => action.id),
                    ]),
                  ].map((step) => (
                    <span
                      key={step}
                      className="rounded border border-border bg-surface-muted px-2.5 py-1 text-xs font-medium capitalize text-secondary"
                    >
                      {step}
                    </span>
                  ))}
                </div>
                <div className="mt-auto flex min-h-14 items-center justify-between gap-3 border-t border-border pt-5">
                  {template.custom ? (
                    <button
                      type="button"
                      className="min-w-32 text-left text-sm font-medium text-accent-ink hover:underline disabled:opacity-50"
                      aria-label={`Use ${template.name}`}
                      disabled={usingTemplate !== null}
                      onClick={async () => {
                        if (usingTemplate) return;
                        setUsingTemplate(template.id);
                        setError("");
                        try {
                          const response = await api.post(
                            `/api/v1/templates/${template.id}/use`,
                          );
                          router.push(
                            `/zap/create?edit=${response.data.zapId}`,
                          );
                        } catch (caught) {
                          setError(getErrorMessage(caught));
                          setUsingTemplate(null);
                        }
                      }}
                    >
                      {usingTemplate === template.id
                        ? "Creating draft…"
                        : "Use this template"}
                    </button>
                  ) : (
                    <Link
                      href={`/zap/create?template=${template.id}`}
                      className="text-sm font-medium text-accent-ink hover:underline"
                      aria-label={`Use ${template.name}`}
                    >
                      Use this template
                    </Link>
                  )}
                  {template.custom && (
                    <div className="flex gap-1">
                      <Tooltip label="Edit template details">
                        <button
                          type="button"
                          className="table-icon-button"
                          aria-label={`Edit ${template.name}`}
                          onClick={() =>
                            setEditing({
                              template: templates.find(
                                (item) => item.id === template.id,
                              )!,
                              kind: "edit",
                            })
                          }
                        >
                          <Icon name="rename" size={16} />
                        </button>
                      </Tooltip>
                      <Tooltip label="Delete template">
                        <button
                          type="button"
                          className="table-icon-button text-danger"
                          aria-label={`Delete ${template.name}`}
                          onClick={() =>
                            setEditing({
                              template: templates.find(
                                (item) => item.id === template.id,
                              )!,
                              kind: "delete",
                            })
                          }
                        >
                          <Icon name="trash" size={16} />
                        </button>
                      </Tooltip>
                    </div>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
        {!loading && !error && !cards.length && (
          <div className="card mt-6 px-6 py-14 text-center">
            <Icon name="template" size={28} className="mx-auto text-subtle" />
            <h2 className="mt-4 text-lg font-medium">
              {query ? "No matching templates" : "No custom templates yet"}
            </h2>
            <p className="mt-2 text-sm text-secondary">
              {query
                ? "Try another search or category."
                : "Open a workflow's options menu and choose Create template."}
            </p>
            <Link href="/dashboard" className="button button-secondary mt-5">
              Browse workflows
            </Link>
          </div>
        )}
      </main>
      {editing && (
        <TemplateDialog
          key={editing.template.id + editing.kind}
          kind={editing.kind}
          name={editing.template.name}
          description={editing.template.description}
          onClose={() => setEditing(null)}
          onSubmit={async (details) => {
            if (editing.kind === "delete") {
              await api.delete(`/api/v1/templates/${editing.template.id}`);
              setTemplates((current) =>
                current.filter((item) => item.id !== editing.template.id),
              );
            } else {
              const response = await api.patch(
                `/api/v1/templates/${editing.template.id}`,
                details,
              );
              setTemplates((current) =>
                current.map((item) =>
                  item.id === editing.template.id
                    ? response.data.template
                    : item,
                ),
              );
            }
          }}
        />
      )}
    </DashboardShell>
  );
}
