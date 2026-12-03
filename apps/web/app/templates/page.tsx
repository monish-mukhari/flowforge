"use client";

import Link from "next/link";
import { PageHeader } from "../../components/PageHeader";
import { DashboardShell } from "../../components/DashboardShell";
import { AppIconStrip } from "../../components/AppIconStrip";
import { starterTemplates } from "../../lib/templates";

export default function TemplatesPage() {
  return (
    <DashboardShell>
      <main className="workspace-page">
        <PageHeader
          title="Templates"
          actions={
            <Link
              href="/zap/create"
              className="button button-secondary text-sm"
            >
              Start from scratch
            </Link>
          }
        />

        <div className="mt-8 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {starterTemplates.map((template) => (
            <article
              key={template.id}
              className="card group flex min-h-[340px] flex-col overflow-hidden transition duration-200 card-interactive"
            >
              <div
                className={`flex h-28 items-center justify-between bg-accent-soft px-6`}
              >
                <span className="rounded-full border border-border-strong bg-surface/75 px-3 py-1 text-xs font-medium uppercase tracking-[0.14em] text-secondary backdrop-blur">
                  Starter
                </span>
                <AppIconStrip
                  apps={[
                    { id: template.trigger },
                    ...template.actions.map((action) => ({ id: action.id })),
                  ]}
                />
              </div>

              <div className="flex flex-1 flex-col p-6">
                <h2 className="text-xl font-medium tracking-[-0.025em]">
                  {template.name}
                </h2>
                <p className="mt-2 text-sm leading-6 text-secondary">
                  {template.description}
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  {[
                    template.trigger,
                    ...template.actions.map((action) => action.id),
                  ].map((step) => (
                    <span
                      key={step}
                      className="rounded-lg border border-border bg-surface-muted px-2.5 py-1 text-xs font-medium capitalize text-secondary"
                    >
                      {step}
                    </span>
                  ))}
                </div>
                <Link
                  href={`/zap/create?template=${template.id}`}
                  className="mt-auto flex items-center justify-between border-t border-surface-strong pt-5 text-sm font-medium text-accent-ink"
                >
                  Use this template
                </Link>
              </div>
            </article>
          ))}
        </div>
      </main>
    </DashboardShell>
  );
}
