"use client";

import { Fragment, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";

type Option = {
  value: string;
  label: string;
  description?: string;
  kind?: string;
  group?: string;
};

/** A themed single-select with keyboard navigation and a viewport-safe popup. */
export function Select({
  label,
  value,
  options: allOptions,
  onChange,
  searchable = false,
  searchLabel = "Search events",
  pairedChevron = false,
  placeholder = "Select an option",
  className = "",
}: {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  className?: string;
  searchable?: boolean;
  searchLabel?: string;
  pairedChevron?: boolean;
  placeholder?: string;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const options = allOptions.filter(
    (option) =>
      !searchable ||
      `${option.label} ${option.description ?? ""}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const search = useRef({ text: "", time: 0 });
  const anchor = useRef({ top: 0, left: 0 });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState({
    left: 0,
    top: 0,
    width: 180,
    maxHeight: 260,
  });
  const selected = allOptions.findIndex((option) => option.value === value);

  function show(index = Math.max(0, selected)) {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect || allOptions.length === 0) return;
    setQuery("");
    anchor.current = { top: rect.top, left: rect.left };
    const height = Math.min(
      allOptions.length * (searchable ? 90 : 36) + (searchable ? 58 : 12),
      searchable ? 380 : 260,
    );
    const below = window.innerHeight - rect.bottom - 12;
    const above = rect.top - 12;
    const flip = below < height && above > below;
    const maxHeight = Math.max(
      72,
      Math.min(searchable ? 380 : 260, flip ? above : below),
    );
    const width = Math.min(Math.max(rect.width, 180), window.innerWidth - 16);
    setPosition({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      top: flip
        ? Math.max(8, rect.top - Math.min(height, maxHeight) - 4)
        : rect.bottom + 4,
      width,
      maxHeight,
    });
    setActive(index);
    setOpen(true);
  }

  useEffect(() => {
    if (open && searchable) input.current?.focus();
  }, [open, searchable]);

  function choose(index: number) {
    if (!options[index]) return;
    onChange(options[index].value);
    setOpen(false);
    trigger.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      const target = event.target as Node;
      if (!trigger.current?.contains(target) && !menu.current?.contains(target))
        setOpen(false);
    }
    const close = () => setOpen(false);
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", close);
    function onScroll(event: Event) {
      if (menu.current?.contains(event.target as Node)) return;
      const rect = trigger.current?.getBoundingClientRect();
      // A scroll queued before opening may arrive after the popup mounts.
      // Dismiss only when the trigger has actually moved from its anchor.
      if (
        !rect ||
        Math.abs(rect.top - anchor.current.top) > 1 ||
        Math.abs(rect.left - anchor.current.left) > 1
      )
        close();
    }
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  useEffect(() => {
    if (open)
      document
        .getElementById(`${id}-${active}`)
        ?.scrollIntoView({ block: "nearest" });
  }, [active, id, open]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-controls={`${id}-list`}
        aria-expanded={open}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        className={`select-trigger ${className}`}
        onClick={() => (open ? setOpen(false) : show())}
        onBlur={(event) => {
          if (!menu.current?.contains(event.relatedTarget as Node))
            setOpen(false);
        }}
        onKeyDown={(event) => {
          if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
            event.preventDefault();
            if (!open)
              show(
                event.key === "End"
                  ? options.length - 1
                  : event.key === "Home"
                    ? 0
                    : Math.max(0, selected),
              );
            else
              setActive((current) =>
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? options.length - 1
                    : (current +
                        (event.key === "ArrowDown" ? 1 : -1) +
                        options.length) %
                      options.length,
              );
          } else if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            if (open) choose(active);
            else show();
          } else if (event.key === "Escape" || event.key === "Tab") {
            if (event.key === "Escape" && open) event.preventDefault();
            setOpen(false);
          } else if (
            event.key.length === 1 &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey
          ) {
            const now = Date.now();
            search.current.text =
              (now - search.current.time < 600 ? search.current.text : "") +
              event.key.toLowerCase();
            search.current.time = now;
            const index = options.findIndex((option) =>
              option.label.toLowerCase().startsWith(search.current.text),
            );
            if (index >= 0) {
              if (open) setActive(index);
              else choose(index);
            }
          }
        }}
      >
        <span
          className={`min-w-0 flex-1 truncate ${pairedChevron && selected < 0 ? "text-subtle" : ""}`}
        >
          {allOptions[selected]?.label || placeholder}
        </span>
        {pairedChevron ? (
          <svg
            aria-hidden="true"
            width="16"
            height="20"
            viewBox="0 0 16 20"
            fill="none"
            className="shrink-0 text-secondary"
          >
            <path
              d="m4.5 7 3.5-3.5L11.5 7M4.5 13l3.5 3.5 3.5-3.5"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          <Icon
            name="chevron"
            size={15}
            className={open ? "rotate-180 text-foreground" : "text-secondary"}
          />
        )}
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            className="select-menu"
            style={position}
            onBlur={(event) => {
              if (
                !event.currentTarget.contains(event.relatedTarget as Node) &&
                !trigger.current?.contains(event.relatedTarget as Node)
              )
                setOpen(false);
            }}
          >
            {searchable && (
              <div className="sticky top-0 z-10 bg-surface p-1 pb-2">
                <input
                  ref={input}
                  role="combobox"
                  aria-label={searchLabel}
                  aria-controls={`${id}-list`}
                  aria-expanded={true}
                  aria-activedescendant={
                    options.length ? `${id}-${active}` : undefined
                  }
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setActive(0);
                  }}
                  placeholder={searchLabel}
                  className="w-full rounded border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:border-accent"
                  onKeyDown={(event) => {
                    if (
                      ["ArrowDown", "ArrowUp", "Home", "End"].includes(
                        event.key,
                      )
                    ) {
                      event.preventDefault();
                      if (options.length)
                        setActive((current) =>
                          event.key === "Home"
                            ? 0
                            : event.key === "End"
                              ? options.length - 1
                              : (current +
                                  (event.key === "ArrowDown" ? 1 : -1) +
                                  options.length) %
                                options.length,
                        );
                    } else if (event.key === "Enter") {
                      event.preventDefault();
                      choose(active);
                    } else if (event.key === "Escape") {
                      event.preventDefault();
                      setOpen(false);
                      trigger.current?.focus();
                    } else if (event.key === "Tab") setOpen(false);
                  }}
                />
              </div>
            )}
            <div id={`${id}-list`} role="listbox" aria-label={label}>
              {!options.length && (
                <p className="px-3 py-4 text-xs text-secondary">
                  No events found.
                </p>
              )}
              {options.map((option, index) => (
                <Fragment key={option.value}>
                  {option.group &&
                    option.group !== options[index - 1]?.group && (
                      <div
                        role="presentation"
                        className="mt-1 border-t border-border px-3 pb-1 pt-3 text-[10px] uppercase tracking-wide text-subtle"
                      >
                        {option.group}
                      </div>
                    )}
                  <div
                    key={option.value}
                    id={`${id}-${index}`}
                    role="option"
                    aria-selected={option.value === value}
                    className={`select-option ${active === index ? "select-option-active" : ""}`}
                    onPointerMove={() => setActive(index)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => choose(index)}
                  >
                    <span className="min-w-0">
                      <span className="flex items-center gap-2">
                        <span>{option.label}</span>
                        {option.kind && (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] ${option.kind === "Instant" ? "bg-success-soft text-success" : "bg-accent-soft text-accent-ink"}`}
                          >
                            {option.kind}
                          </span>
                        )}
                      </span>
                      {option.description && (
                        <span className="mt-1 block text-xs leading-5 text-secondary">
                          {option.description}
                        </span>
                      )}
                    </span>
                    {option.value === value && (
                      <Icon
                        name="check"
                        size={15}
                        className="text-accent-ink"
                      />
                    )}
                  </div>
                </Fragment>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
