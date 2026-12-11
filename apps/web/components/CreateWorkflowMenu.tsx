"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import { ImportWorkflowDialog } from "./ImportWorkflowDialog";

export function CreateWorkflowMenu({
  variant = "page",
}: {
  variant?: "page" | "sidebar" | "icon";
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const anchor = useRef({ top: 0, left: 0 });
  const focusLast = useRef(false);
  const [open, setOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  function close(restore = false) {
    setOpen(false);
    if (restore) trigger.current?.focus({ preventScroll: true });
  }
  function show(last = false) {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return;
    anchor.current = { top: rect.top, left: rect.left };
    focusLast.current = last;
    setPosition({
      top: rect.bottom + 6,
      left: Math.max(
        8,
        Math.min(
          variant === "sidebar" ? rect.left : rect.right - 224,
          window.innerWidth - 232,
        ),
      ),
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
        rect.bottom + height + 14 > window.innerHeight
          ? rect.top - height - 6
          : rect.bottom + 6,
      ),
    }));
    const items =
      menu.current.querySelectorAll<HTMLElement>('[role="menuitem"]');
    items[focusLast.current ? items.length - 1 : 0]?.focus({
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
    const resize = () => close();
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
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    window.addEventListener("resize", resize);
    window.addEventListener("scroll", scroll, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", scroll, true);
    };
  }, [open]);
  const itemClass =
    "flex min-h-10 w-full items-center gap-3 rounded-sm px-3 py-2.5 text-left text-sm text-foreground outline-none hover:bg-surface-strong focus-visible:bg-surface-strong";
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={
          variant === "icon"
            ? "shell-icon-button md:hidden"
            : variant === "sidebar"
              ? "button button-primary sidebar-create"
              : "button button-primary gap-2 text-sm"
        }
        aria-label="Create"
        aria-haspopup="menu"
        aria-controls={open ? id : undefined}
        aria-expanded={open}
        onClick={() => (open ? close() : show())}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            show(event.key === "ArrowUp");
          }
        }}
      >
        <Icon name="plus" size={variant === "icon" ? 20 : 18} />
        {variant !== "icon" && (
          <span className={variant === "sidebar" ? "sidebar-label" : ""}>
            Create
          </span>
        )}
        {variant === "page" && <Icon name="chevron" size={14} />}
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            id={id}
            role="menu"
            aria-label="Create workflow options"
            className="dropdown-panel fixed z-[1000] w-56"
            style={position}
            onKeyDown={(event) => {
              const items = Array.from(
                menu.current?.querySelectorAll<HTMLElement>(
                  '[role="menuitem"]',
                ) ?? [],
              );
              const index = items.indexOf(
                document.activeElement as HTMLElement,
              );
              if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
                event.preventDefault();
                items[
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? items.length - 1
                      : (index +
                          (event.key === "ArrowDown" ? 1 : -1) +
                          items.length) %
                        items.length
                ]?.focus();
              } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                close(true);
              } else if (event.key === "Tab") close(true);
            }}
          >
            <Link
              href="/zap/create"
              role="menuitem"
              className={itemClass}
              onClick={() => close()}
            >
              <Icon name="workflow" size={19} />
              Create workflow
            </Link>
            <Link
              href="/jona"
              role="menuitem"
              className={itemClass}
              onClick={() => close()}
            >
              <Icon name="spark" size={19} />
              Create with Jona
            </Link>
            <button
              type="button"
              role="menuitem"
              className={itemClass}
              onClick={() => {
                close(true);
                setImportOpen(true);
              }}
            >
              <Icon name="upload" size={19} />
              Import workflow
            </button>
          </div>,
          document.body,
        )}
      {importOpen &&
        createPortal(
          <ImportWorkflowDialog onClose={() => setImportOpen(false)} />,
          document.body,
        )}
    </>
  );
}
