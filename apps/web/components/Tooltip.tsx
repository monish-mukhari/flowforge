"use client";

import {
  cloneElement,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { createPortal } from "react-dom";

/** Compact, themed hints for icon controls, available to pointer and keyboard users. */
export function Tooltip({
  label,
  children,
  className = "",
  disabled = false,
}: {
  label: string;
  children: ReactElement<{ "aria-describedby"?: string }>;
  className?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const trigger = useRef<HTMLSpanElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0, above: false });
  function close() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setOpen(false);
  }
  function show() {
    if (disabled) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (!trigger.current) return;
      setOpen(true);
    }, 300);
  }
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  useEffect(() => {
    if (!open) return;
    const dismiss = () => setOpen(false);
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("keydown", escape);
    };
  }, [open]);
  useLayoutEffect(() => {
    if (!open || disabled || !bubble.current || !trigger.current) return;
    const anchor = trigger.current.getBoundingClientRect();
    const width = bubble.current.getBoundingClientRect().width;
    const above = window.innerHeight - anchor.bottom < 48;
    setPosition({
      left: Math.max(
        width / 2 + 8,
        Math.min(
          window.innerWidth - width / 2 - 8,
          anchor.left + anchor.width / 2,
        ),
      ),
      top: above ? anchor.top - 8 : anchor.bottom + 8,
      above,
    });
  }, [open, disabled, label]);
  const visible = open && !disabled;
  return (
    <span
      ref={trigger}
      className={`ui-tooltip-trigger ${className}`}
      onPointerEnter={(event) => {
        if (event.pointerType !== "touch") show();
      }}
      onPointerLeave={close}
      onFocus={show}
      onBlur={close}
      onPointerDown={close}
      onClick={close}
    >
      {cloneElement(children, {
        "aria-describedby": visible
          ? [children.props["aria-describedby"], id].filter(Boolean).join(" ")
          : children.props["aria-describedby"],
      })}
      {visible &&
        createPortal(
          <span
            ref={bubble}
            id={id}
            role="tooltip"
            className={`ui-tooltip ${position.above ? "ui-tooltip-above" : ""}`}
            style={{ left: position.left, top: position.top }}
          >
            {label}
          </span>,
          document.body,
        )}
    </span>
  );
}
