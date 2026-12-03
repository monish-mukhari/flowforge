"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";

type Option = { value: string; label: string };

/** A themed single-select with keyboard navigation and a viewport-safe popup. */
export function Select({
  label,
  value,
  options,
  onChange,
  className = "",
}: {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  className?: string;
}) {
  const id = useId();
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
  const selected = options.findIndex((option) => option.value === value);

  function show(index = Math.max(0, selected)) {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect || options.length === 0) return;
    anchor.current = { top: rect.top, left: rect.left };
    const height = Math.min(options.length * 36 + 12, 260);
    const below = window.innerHeight - rect.bottom - 12;
    const above = rect.top - 12;
    const flip = below < height && above > below;
    const maxHeight = Math.max(72, Math.min(260, flip ? above : below));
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
        <span className="min-w-0 flex-1 truncate">
          {options[selected]?.label || "Select an option"}
        </span>
        <Icon
          name="chevron"
          size={15}
          className={open ? "rotate-180 text-foreground" : "text-secondary"}
        />
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            id={`${id}-list`}
            role="listbox"
            aria-label={label}
            className="select-menu"
            style={position}
          >
            {options.map((option, index) => (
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
                <span>{option.label}</span>
                {option.value === value && (
                  <Icon name="check" size={15} className="text-accent-ink" />
                )}
              </div>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
