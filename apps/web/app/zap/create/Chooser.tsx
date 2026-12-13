import { useState } from "react";
import { ACTION_CATALOG } from "@repo/connectors/catalog";
import { AppIcon } from "../../../components/AppIcon";
import type { AppOption } from "../../../lib/types";

export function Chooser({
  items,
  selectedId,
  onSelect,
  title,
}: {
  items: AppOption[];
  selectedId?: string;
  onSelect: (app: AppOption) => void;
  title: string;
}) {
  const [query, setQuery] = useState("");
  const matches = items.filter((app) =>
    [
      app.name,
      app.description,
      ...(ACTION_CATALOG[app.id] ?? []).map((event) => event.label),
    ]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <div>
      <p className="mb-3 text-sm font-medium">{title}</p>
      {items.length > 8 && (
        <input
          type="search"
          aria-label="Search apps and actions"
          placeholder="Search apps and actions"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="mb-4 w-full rounded border border-border-strong bg-surface px-3 py-2.5 text-sm outline-none focus:border-accent"
        />
      )}
      {!matches.length && (
        <p className="text-xs text-secondary">No matching apps or actions.</p>
      )}
      <div className="space-y-3">
        {matches.map((app) => (
          <button
            key={app.id}
            onClick={() => onSelect(app)}
            className={`flex w-full items-center gap-4 rounded-lg border p-4 text-left hover:bg-background ${selectedId === app.id ? "border-accent bg-accent-soft ring-2 ring-accent-soft" : "border-border-strong"}`}
          >
            <AppIcon app={app} />
            <div>
              <div className="font-medium">{app.name}</div>
              <div className="mt-0.5 text-xs text-subtle">
                {app.description ||
                  (app.id === "webhook"
                    ? "Catch a POST request"
                    : "Configure this action")}
              </div>
            </div>
            {selectedId === app.id && (
              <span className="ml-auto text-accent-ink">✓</span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
