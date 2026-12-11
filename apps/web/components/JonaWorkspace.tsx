"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { DashboardShell } from "./DashboardShell";
import { JonaMark } from "./JonaMark";
import { Icon } from "./Icon";
import { JonaRecents } from "./JonaRecents";

export type JonaSessionState = {
  conversationId?: string;
  busy: boolean;
  loading: boolean;
};

export function JonaWorkspace({
  children,
  activeId,
  busy,
  loading,
  onNewChat,
}: {
  children: ReactNode;
  activeId?: string;
  busy: boolean;
  loading: boolean;
  onNewChat: () => void;
}) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(256);
  const [resizing, setResizing] = useState(false);
  const workspace = useRef<HTMLElement>(null);
  const sidebarSize = useRef(256);
  const sidebarDrag = useRef<{ x: number; width: number }>();
  const mobileHistory = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (mobileHistory.current) mobileHistory.current.open = false;
  }, [activeId]);
  const resizeSidebar = useCallback((value: number, persist = false) => {
    const maximum = Math.max(
      220,
      Math.min(400, (workspace.current?.clientWidth ?? 760) - 360),
    );
    const width = Math.max(220, Math.min(maximum, Math.round(value)));
    sidebarSize.current = width;
    setSidebarWidth(width);
    if (persist)
      window.localStorage.setItem(
        "flowforge-jona-sidebar-width",
        String(width),
      );
  }, []);
  function toggleSidebar() {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    window.localStorage.setItem(
      "flowforge-jona-sidebar-collapsed",
      String(next),
    );
  }
  useEffect(() => {
    setSidebarCollapsed(
      window.localStorage.getItem("flowforge-jona-sidebar-collapsed") ===
        "true",
    );
    const saved = Number(
      window.localStorage.getItem("flowforge-jona-sidebar-width"),
    );
    if (Number.isFinite(saved) && saved >= 220) resizeSidebar(saved);
  }, [resizeSidebar]);
  return (
    <DashboardShell>
      <main
        ref={workspace}
        className="jona-workspace"
        data-jona-sidebar-collapsed={sidebarCollapsed}
        data-resizing={resizing}
        style={{ "--jona-sidebar-width": `${sidebarWidth}px` } as CSSProperties}
      >
        <header className="jona-header flex items-center justify-between">
          <div className="jona-header-brand flex items-center gap-2">
            <JonaMark size={28} />
            <h1 className="text-xl font-semibold leading-none tracking-tight">
              Jona
            </h1>
            <span className="inline-flex h-5 items-center justify-center rounded-full border border-accent-border bg-accent-soft px-1.5 text-[11px] font-medium leading-none text-accent-ink">
              Beta
            </span>
            <button
              type="button"
              className="ml-auto hidden h-7 w-7 shrink-0 items-center justify-center rounded text-secondary hover:bg-surface-strong hover:text-foreground lg:inline-flex"
              aria-label={
                sidebarCollapsed
                  ? "Expand Jona sidebar"
                  : "Collapse Jona sidebar"
              }
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!sidebarCollapsed}
              aria-controls="jona-sidebar"
              onClick={toggleSidebar}
            >
              <Icon name="panel" size={18} />
            </button>
          </div>
          <div className="relative flex items-center gap-2 pr-3">
            <details
              ref={mobileHistory}
              className="lg:hidden"
              onClick={(event) => {
                if ((event.target as Element).closest("a[href]"))
                  event.currentTarget.open = false;
              }}
            >
              <summary
                aria-label="Recent chats"
                className="flex cursor-pointer list-none items-center justify-center p-2"
              >
                <Icon name="panel" size={18} />
              </summary>
              <div className="absolute right-0 top-full z-40 mt-2 max-h-[60dvh] w-64 overflow-y-auto rounded-lg border border-border bg-surface p-3 shadow-lg">
                <JonaRecents activeId={activeId} />
              </div>
            </details>
            <button
              type="button"
              className="button button-secondary"
              disabled={busy || loading}
              onClick={() => {
                if (mobileHistory.current) mobileHistory.current.open = false;
                onNewChat();
              }}
            >
              <Icon name="plus" size={16} />
              New chat
            </button>
          </div>
        </header>
        <div className="jona-workspace-body">
          <aside
            id="jona-sidebar"
            aria-label="Jona sidebar"
            className="jona-sidebar"
          >
            <JonaRecents activeId={activeId} />
          </aside>
          <section className="jona-chat" aria-label="Jona conversation">
            {children}
          </section>
        </div>
        <div
          className="jona-sidebar-resizer"
          role="separator"
          tabIndex={sidebarCollapsed ? -1 : 0}
          aria-label="Resize Jona sidebar"
          aria-controls="jona-sidebar"
          aria-orientation="vertical"
          aria-valuemin={220}
          aria-valuemax={400}
          aria-valuenow={sidebarWidth}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            event.currentTarget.focus();
            event.currentTarget.setPointerCapture(event.pointerId);
            sidebarDrag.current = {
              x: event.clientX,
              width: sidebarSize.current,
            };
            setResizing(true);
          }}
          onPointerMove={(event) => {
            if (sidebarDrag.current)
              resizeSidebar(
                sidebarDrag.current.width +
                  event.clientX -
                  sidebarDrag.current.x,
              );
          }}
          onPointerUp={(event) => {
            if (!sidebarDrag.current) return;
            sidebarDrag.current = undefined;
            setResizing(false);
            resizeSidebar(sidebarSize.current, true);
            event.currentTarget.releasePointerCapture(event.pointerId);
          }}
          onPointerCancel={() => {
            sidebarDrag.current = undefined;
            setResizing(false);
            resizeSidebar(sidebarSize.current, true);
          }}
          onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
              return;
            event.preventDefault();
            resizeSidebar(
              event.key === "Home"
                ? 220
                : event.key === "End"
                  ? 400
                  : sidebarWidth + (event.key === "ArrowRight" ? 16 : -16),
              true,
            );
          }}
        />
      </main>
    </DashboardShell>
  );
}
