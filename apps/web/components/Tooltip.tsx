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
import { usePathname } from "next/navigation";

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
  const pathname = usePathname();
  const trigger = useRef<HTMLSpanElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hovered = useRef(false);
  const keyboardFocused = useRef(false);
  const enabled = useRef(!disabled);
  enabled.current = !disabled;
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0, above: false });
  function close() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setOpen(false);
  }
  function show() {
    if (!enabled.current) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      if (
        trigger.current &&
        enabled.current &&
        (hovered.current || keyboardFocused.current)
      )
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
    hovered.current = false;
    keyboardFocused.current = false;
    close();
  }, [disabled, pathname]);
  useEffect(() => {
    const dismiss = () => {
      hovered.current = false;
      keyboardFocused.current = false;
      close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    const visibility = () => {
      if (document.hidden) dismiss();
    };
    const pointerMove = (event: PointerEvent) => {
      if (!hovered.current) return;
      const rect = trigger.current?.getBoundingClientRect();
      if (
        !rect ||
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      ) {
        hovered.current = false;
        if (!keyboardFocused.current) close();
      }
    };
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    window.addEventListener("blur", dismiss);
    window.addEventListener("keydown", escape);
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("pointermove", pointerMove, { passive: true });
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("blur", dismiss);
      window.removeEventListener("keydown", escape);
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("pointermove", pointerMove);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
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
        if (event.pointerType !== "touch") {
          hovered.current = true;
          show();
        }
      }}
      onPointerLeave={() => {
        hovered.current = false;
        if (!keyboardFocused.current) close();
      }}
      onFocus={(event) => {
        keyboardFocused.current = event.target.matches(":focus-visible");
        if (keyboardFocused.current) show();
      }}
      onBlur={() => {
        keyboardFocused.current = false;
        close();
      }}
      onPointerDown={() => {
        keyboardFocused.current = false;
        close();
      }}
      onClick={() => {
        keyboardFocused.current = false;
        close();
      }}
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
