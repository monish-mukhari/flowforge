"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Icon, type IconName } from "./Icon";
import { Tooltip } from "./Tooltip";
import type { Zap } from "../lib/types";

export type WorkflowActionHandlers = {
  onFavorite: (zap: Zap) => void;
  onRename: (zap: Zap) => void;
  onDuplicate: (zap: Zap) => void;
  onExport: (zap: Zap) => void;
  onCopy: (zap: Zap) => void;
  onDelete: (zap: Zap) => void;
  onTemplate: (zap: Zap) => void;
};

export function WorkflowRowActions({
  zap,
  handlers,
  busy,
  copied,
}: {
  zap: Zap;
  handlers: WorkflowActionHandlers;
  busy: boolean;
  copied: boolean;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const anchor = useRef({ top: 0, left: 0 });
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const focusLast = useRef(false);
  const canEdit =
    ["OWNER", "ADMIN", "EDITOR"].includes(zap.accessRole ?? "VIEWER") &&
    zap.status !== "ARCHIVED";
  const canManage = ["OWNER", "ADMIN"].includes(zap.accessRole ?? "VIEWER");
  const items: {
    label: string;
    icon: IconName;
    href?: string;
    action?: () => void;
    danger?: boolean;
  }[] = [
    ...(canEdit
      ? [
          {
            label: "Rename",
            icon: "rename" as const,
            action: () => handlers.onRename(zap),
          },
          {
            label: "Edit workflow",
            icon: "workflow" as const,
            href: `/zap/create?edit=${zap.id}`,
          },
        ]
      : []),
    {
      label: "View history",
      icon: "history",
      href: `/runs?workflowId=${zap.id}`,
    },
    ...(zap.trigger
      ? [
          {
            label: "Duplicate",
            icon: "copy" as const,
            action: () => handlers.onDuplicate(zap),
          },
        ]
      : []),
    {
      label: "Export workflow",
      icon: "download",
      action: () => handlers.onExport(zap),
    },
    ...(zap.trigger && zap.actions.length
      ? [
          {
            label: "Create template",
            icon: "template" as const,
            action: () => handlers.onTemplate(zap),
          },
        ]
      : []),
    ...(zap.trigger?.type.id === "webhook"
      ? [
          {
            label: copied ? "Webhook URL copied" : "Copy webhook URL",
            icon: copied ? ("check" as const) : ("link" as const),
            action: () => handlers.onCopy(zap),
          },
        ]
      : []),
    ...(canManage
      ? [
          {
            label: "Delete",
            icon: "trash" as const,
            action: () => handlers.onDelete(zap),
            danger: true,
          },
        ]
      : []),
  ];

  function close(restore = false) {
    setOpen(false);
    if (restore) trigger.current?.focus({ preventScroll: true });
  }
  function show(last = false) {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return;
    focusLast.current = last;
    anchor.current = { top: rect.top, left: rect.left };
    setPosition({
      top: rect.bottom + 4,
      left: Math.max(8, Math.min(rect.right - 208, window.innerWidth - 216)),
    });
    setOpen(true);
  }
  useLayoutEffect(() => {
    if (!open || !menu.current || !trigger.current) return;
    const rect = trigger.current.getBoundingClientRect();
    const height = menu.current.getBoundingClientRect().height;
    setPosition((current) => ({
      ...current,
      top: Math.max(
        8,
        rect.bottom + height + 12 > window.innerHeight
          ? rect.top - height - 4
          : rect.bottom + 4,
      ),
    }));
    const buttons =
      menu.current.querySelectorAll<HTMLElement>('[role="menuitem"]');
    buttons[focusLast.current ? buttons.length - 1 : 0]?.focus({
      preventScroll: true,
    });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (
        !menu.current?.contains(event.target as Node) &&
        !trigger.current?.contains(event.target as Node)
      )
        close();
    };
    const scroll = (event: Event) => {
      if (menu.current?.contains(event.target as Node)) return;
      const rect = trigger.current?.getBoundingClientRect();
      if (
        !rect ||
        Math.abs(rect.top - anchor.current.top) > 1 ||
        Math.abs(rect.left - anchor.current.left) > 1
      )
        close();
    };
    const resize = () => close();
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", resize);
    };
  }, [open]);

  return (
    <div className="flex shrink-0 items-center justify-end gap-1">
      <Tooltip
        label={zap.isFavorite ? "Remove from favorites" : "Add to favorites"}
      >
        <button
          type="button"
          className={`table-icon-button ${zap.isFavorite ? "text-accent-ink" : ""}`}
          aria-label={`${zap.isFavorite ? "Remove" : "Add"} ${zap.name} ${zap.isFavorite ? "from" : "to"} favorites`}
          aria-pressed={Boolean(zap.isFavorite)}
          disabled={busy}
          onClick={() => handlers.onFavorite(zap)}
        >
          <Icon
            name="star"
            size={16}
            className={zap.isFavorite ? "fill-current" : ""}
          />
        </button>
      </Tooltip>
      <Tooltip label="Workflow options" disabled={open}>
        <button
          ref={trigger}
          type="button"
          className="table-icon-button"
          aria-label={`Options for ${zap.name}`}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          disabled={busy}
          onClick={() => (open ? close() : show())}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              show(event.key === "ArrowUp");
            }
          }}
        >
          <Icon name="more" size={17} />
        </button>
      </Tooltip>
      {open &&
        createPortal(
          <div
            ref={menu}
            id={id}
            role="menu"
            aria-label={`Options for ${zap.name}`}
            className="dropdown-panel fixed z-[1000] w-52"
            style={{ ...position, maxHeight: "calc(100vh - 16px)" }}
            onKeyDown={(event) => {
              const buttons = Array.from(
                menu.current?.querySelectorAll<HTMLElement>(
                  '[role="menuitem"]',
                ) ?? [],
              );
              const index = buttons.indexOf(
                document.activeElement as HTMLElement,
              );
              if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
                event.preventDefault();
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? buttons.length - 1
                      : (index +
                          (event.key === "ArrowDown" ? 1 : -1) +
                          buttons.length) %
                        buttons.length;
                buttons[next]?.focus();
              } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                close(true);
              } else if (event.key === "Tab") close(true);
            }}
          >
            {items.map((item) => {
              const className = `flex min-h-9 w-full items-center gap-2.5 rounded-sm px-2.5 py-2 text-left text-sm outline-none hover:bg-surface-strong focus-visible:bg-surface-strong ${item.danger ? "mt-1 border-t border-border text-danger" : "text-foreground"}`;
              return item.href ? (
                <Link
                  key={item.label}
                  href={item.href}
                  role="menuitem"
                  className={className}
                  onClick={() => close()}
                >
                  <Icon name={item.icon} size={16} />
                  {item.label}
                </Link>
              ) : (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  className={className}
                  onClick={() => {
                    close(true);
                    item.action?.();
                  }}
                >
                  <Icon name={item.icon} size={16} />
                  {item.label}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}
