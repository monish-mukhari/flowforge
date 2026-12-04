"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { DashboardShell } from "../../components/DashboardShell";
import { JonaMark } from "../../components/JonaMark";
import { api, getErrorMessage } from "../../lib/api";
import type { JonaCatalog } from "../../lib/jona";

export default function JonaPage() {
  const [catalog, setCatalog] = useState<JonaCatalog>();
  const [error, setError] = useState("");
  useEffect(() => {
    void api
      .get("/api/v1/jona")
      .then((response) => setCatalog(response.data))
      .catch((caught) => setError(getErrorMessage(caught)));
  }, []);
  return (
    <DashboardShell>
      <main className="workspace-page">
        <div className="flex flex-wrap items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <JonaMark size={64} />
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-accent">
                AI by FlowForge
              </p>
              <h1 className="mt-1 text-3xl font-semibold tracking-tight">
                Say hello to Jona<span className="text-accent">.</span>
              </h1>
            </div>
          </div>
          <Link href="/zap/create" className="button button-primary">
            Build with Jona
          </Link>
        </div>
        <p className="mt-5 max-w-xl text-sm leading-6 text-secondary">
          A thoughtful little helper for your workflows. Turn data into
          summaries, answers, and ideas. Pick a tier; Jona takes care of the
          model.
        </p>
        {error && (
          <p role="alert" className="mt-5 text-sm text-accent">
            {error}
          </p>
        )}
        <section className="mt-8 grid gap-4 lg:grid-cols-[1fr_2fr]">
          <div className="rounded-2xl border border-accent-border bg-accent-soft p-6">
            <p className="text-xs font-medium uppercase tracking-wider text-accent-ink">
              Your Jona balance
            </p>
            <div className="mt-4 text-5xl font-semibold tracking-tight">
              {catalog ? catalog.balance.toLocaleString() : "…"}
              <span className="ml-2 text-base font-normal text-secondary">
                credits
              </span>
            </div>
            <p className="mt-4 text-xs leading-5 text-secondary">
              {catalog?.starterCredits ?? 100} starter credits, granted once.
              Successful steps use credits; final failures are refunded.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {catalog?.tiers.map((tier) => (
              <div key={tier.id} className="card p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-medium">{tier.name}</h2>
                  <span className="rounded bg-surface-strong px-2 py-1 text-xs">
                    {tier.credits} credit{tier.credits > 1 ? "s" : ""}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-5 text-secondary">
                  {tier.available
                    ? tier.description
                    : "Managed capacity not enabled. Available with your own provider key."}
                </p>
              </div>
            ))}
          </div>
        </section>
        <section className="mt-9">
          <h2 className="text-lg font-medium">Recent usage</h2>
          <p className="mt-1 text-xs text-subtle">
            One charge per successful step. Retries keep the same reservation.
            Credits belong to the workflow owner.
          </p>
          <div className="mt-4 overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface-strong text-xs text-secondary">
                <tr>
                  {["When", "Model", "Tier", "Status", "Credits", "Run"].map(
                    (label) => (
                      <th
                        key={label}
                        className="whitespace-nowrap px-4 py-3 font-medium"
                      >
                        {label}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {catalog?.usage.map((row) => (
                  <tr key={row.id} className="border-t border-border">
                    <td className="whitespace-nowrap px-4 py-3 text-xs">
                      {new Date(row.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-xs">{row.model}</td>
                    <td className="px-4 py-3 capitalize">{row.tier}</td>
                    <td className="px-4 py-3 text-xs">
                      {row.status === "RESERVED"
                        ? "Reserved"
                        : row.status === "CHARGED"
                          ? "Used"
                          : "Refunded"}
                    </td>
                    <td className="px-4 py-3">{row.credits}</td>
                    <td className="px-4 py-3">
                      <Link
                        href={`/zap/${row.workflowId}`}
                        className="text-accent"
                      >
                        {row.runId.slice(0, 8)} →
                      </Link>
                    </td>
                  </tr>
                ))}
                {catalog && catalog.usage.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-5 py-10 text-center text-sm text-subtle"
                    >
                      Your first Jona workflow starts the story. No credits used
                      yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </DashboardShell>
  );
}
