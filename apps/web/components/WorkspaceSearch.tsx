"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon, type IconName } from "./Icon";
import { api } from "../lib/api";

type SearchItem = {
  id: string;
  title: string;
  subtitle: string;
  href: string;
  icon: IconName;
};
const sections: SearchItem[] = [
  {
    id: "workflows",
    title: "My workflows",
    subtitle: "Section",
    href: "/dashboard",
    icon: "workflow",
  },
  {
    id: "runs",
    title: "Run history",
    subtitle: "Section",
    href: "/runs",
    icon: "history",
  },
  {
    id: "connections",
    title: "Connections",
    subtitle: "Apps and credentials",
    href: "/connections",
    icon: "connections",
  },
  {
    id: "templates",
    title: "Templates",
    subtitle: "Starter workflows",
    href: "/templates",
    icon: "templates",
  },
  {
    id: "crypto",
    title: "Crypto settings",
    subtitle: "Solana wallet",
    href: "/crypto",
    icon: "crypto",
  },
  {
    id: "workspace",
    title: "Workspace",
    subtitle: "People and settings",
    href: "/workspace",
    icon: "workspace",
  },
];

/** The header itself is the search input; results stay anchored beneath it. */
export function WorkspaceSearch() {
  const router = useRouter();
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const mobileButton = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [items, setItems] = useState<SearchItem[]>(sections);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [active, setActive] = useState(0);
  const [focusRequest, setFocusRequest] = useState(0);
  const matching = items
    .filter((item) =>
      `${item.title} ${item.subtitle}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    )
    .slice(0, 8);

  function focusSearch() {
    setMobileOpen(true);
    setOpen(true);
    setFocusRequest((request) => request + 1);
  }
  useLayoutEffect(() => {
    if (focusRequest) {
      input.current?.focus();
      input.current?.select();
    }
  }, [focusRequest]);
  function dismissMobile() {
    setOpen(false);
    setMobileOpen(false);
    requestAnimationFrame(() => mobileButton.current?.focus());
  }
  function navigate(item: SearchItem) {
    setOpen(false);
    setMobileOpen(false);
    setQuery("");
    input.current?.blur();
    router.push(item.href);
  }
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        focusSearch();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    if (!open && !mobileOpen) return;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) {
        setOpen(false);
        setMobileOpen(false);
      }
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, mobileOpen]);
  useEffect(() => {
    if (!open) return;
    let current = true;
    setLoading(true);
    setLoadFailed(false);
    void Promise.allSettled([
      api.get("/api/v1/zap"),
      api.get("/api/v1/zap/runs"),
      api.get("/api/v1/connections/catalog"),
    ]).then(([workflows, runs, catalog]) => {
      if (!current) return;
      const next: SearchItem[] = [];
      if (workflows.status === "fulfilled")
        for (const zap of workflows.value.data.zaps ?? [])
          next.push({
            id: `workflow-${zap.id}`,
            title: zap.name,
            subtitle: `Workflow - ${String(zap.status).toLowerCase()}`,
            href: `/zap/${zap.id}`,
            icon: "workflow",
          });
      if (runs.status === "fulfilled")
        for (const run of runs.value.data.runs ?? [])
          next.push({
            id: `run-${run.id}`,
            title: run.zap?.name ?? "Workflow run",
            subtitle: `Run - ${String(run.status).toLowerCase()} - ${run.id.slice(0, 8)}`,
            href: run.zap ? `/zap/${run.zap.id}` : "/runs",
            icon: "history",
          });
      if (catalog.status === "fulfilled")
        for (const app of catalog.value.data.connectors ?? [])
          next.push({
            id: `app-${app.id}`,
            title: app.name,
            subtitle: "App connection",
            href: "/connections",
            icon: "connections",
          });
      setItems([...next, ...sections]);
      setActive(0);
      setLoadFailed(
        [workflows, runs, catalog].some(
          (result) => result.status === "rejected",
        ),
      );
      setLoading(false);
    });
    return () => {
      current = false;
    };
  }, [open]);
  useEffect(() => {
    if (open)
      document
        .getElementById(`${id}-${active}`)
        ?.scrollIntoView({ block: "nearest" });
  }, [active, id, open]);

  return (
    <div
      ref={root}
      className={`workspace-search ${mobileOpen ? "workspace-search-mobile-open" : ""}`}
      onBlur={() => {
        // Allow focus to transfer from the mobile trigger into the same field.
        requestAnimationFrame(() => {
          if (!root.current?.contains(document.activeElement)) {
            setOpen(false);
            setMobileOpen(false);
          }
        });
      }}
    >
      <button
        ref={mobileButton}
        type="button"
        className="workspace-search-mobile-button shell-icon-button"
        aria-label="Search workspace"
        onClick={focusSearch}
      >
        <Icon name="search" />
      </button>
      <div className="workspace-search-field">
        <button
          type="button"
          className="workspace-search-close search-clear"
          aria-label="Close search"
          onClick={dismissMobile}
        >
          <Icon name="next" size={18} className="rotate-180" />
        </button>
        <Icon name="search" size={18} />
        <input
          ref={input}
          type="text"
          role="combobox"
          aria-label="Search workspace"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={`${id}-results`}
          aria-activedescendant={
            open && matching[active] ? `${id}-${active}` : undefined
          }
          autoComplete="off"
          spellCheck={false}
          placeholder="Search workflows, apps, and more"
          value={query}
          onFocus={() => {
            setOpen(true);
            setActive(0);
          }}
          onClick={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setOpen(true);
              if (matching.length)
                setActive(
                  open
                    ? (active +
                        (event.key === "ArrowDown" ? 1 : -1) +
                        matching.length) %
                        matching.length
                    : event.key === "ArrowDown"
                      ? 0
                      : matching.length - 1,
                );
            } else if (event.key === "Enter" && open && matching[active]) {
              event.preventDefault();
              navigate(matching[active]);
            } else if (event.key === "Escape") {
              event.preventDefault();
              setOpen(false);
              if (window.innerWidth < 768) dismissMobile();
            } else if (event.key === "Tab") {
              setOpen(false);
            }
          }}
        />
        {query && (
          <button
            type="button"
            className="search-clear"
            aria-label="Clear search"
            onClick={() => {
              setQuery("");
              setActive(0);
              input.current?.focus();
              setOpen(true);
            }}
          >
            <Icon name="close" size={14} />
          </button>
        )}
        <kbd>Ctrl K</kbd>
      </div>
      {open && (
        <div className="dropdown-panel workspace-search-results">
          {loading && (
            <p role="status" className="search-message">
              Loading results...
            </p>
          )}
          {loadFailed && (
            <p role="status" className="search-message">
              Some results could not be loaded. Try again shortly.
            </p>
          )}
          {!loading && matching.length === 0 && (
            <p role="status" className="search-message">
              No results for &quot;{query}&quot;.
            </p>
          )}
          <div
            id={`${id}-results`}
            role="listbox"
            aria-label="Workspace search results"
          >
            {matching.map((item, index) => (
              <div
                key={item.id}
                id={`${id}-${index}`}
                role="option"
                aria-selected={index === active}
                className="workspace-search-result"
                onMouseDown={(event) => event.preventDefault()}
                onPointerMove={() => setActive(index)}
                onClick={() => navigate(item)}
              >
                <Icon name={item.icon} size={18} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{item.title}</span>
                  <span className="block truncate text-xs text-secondary">
                    {item.subtitle}
                  </span>
                </span>
                <Icon name="next" size={14} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
