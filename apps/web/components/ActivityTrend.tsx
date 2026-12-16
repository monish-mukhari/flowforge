"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "../lib/api";

type Day = { day: string; total: number; failed: number };
export function ActivityTrend({ firstRun }: { firstRun: boolean }) {
  const [days, setDays] = useState<Day[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    if (!firstRun)
      void api
        .get<{ trend: Day[] }>("/api/v1/zap/activity", {
          signal: controller.signal,
        })
        .then((response) => setDays(response.data.trend ?? []))
        .catch(() => setDays([]));
    return () => controller.abort();
  }, [firstRun]);
  if (firstRun)
    return (
      <section className="card mt-5 p-5 text-sm">
        <h2 className="text-base font-medium">Start your first workflow</h2>
        <ol className="mt-3 grid gap-4 sm:grid-cols-3">
          <li>
            <Link className="text-accent-ink" href="/templates">
              1. Choose a template
            </Link>
            <p>Pick a trigger and review the example fields.</p>
          </li>
          <li>
            <Link className="text-accent-ink" href="/connections">
              2. Connect your apps
            </Link>
            <p>Sign in and approve the permissions for each app.</p>
          </li>
          <li>
            <Link className="text-accent-ink" href="/zap/create">
              3. Test and publish
            </Link>
            <p>Check a sample and review side effects before publishing.</p>
          </li>
        </ol>
      </section>
    );
  if (!days.length) return null;
  const peak = Math.max(1, ...days.map((day) => day.total));
  return (
    <Link
      href="/operations"
      className="card mt-4 flex flex-wrap items-center justify-between gap-4 p-4 text-sm"
    >
      <div>
        <h2 className="font-medium">My runs over 14 days</h2>
        <p className="text-secondary">
          {days.reduce((sum, d) => sum + d.total, 0)} runs including{" "}
          {days.reduce((sum, d) => sum + d.failed, 0)} failures
        </p>
      </div>
      <div className="flex h-12 items-end gap-1">
        {days.map((day) => (
          <span
            key={day.day}
            title={day.day + " / " + day.total + " runs"}
            className="w-3 rounded-sm bg-accent"
            style={{
              height: Math.max(3, (day.total * 100) / peak) + "%",
              opacity: day.total ? 1 : 0.25,
            }}
          />
        ))}
      </div>
    </Link>
  );
}
