"use client";

import type { ReactNode } from "react";

export function SecondaryButton({
  children,
  onClick,
  size = "small",
}: {
  children: ReactNode;
  onClick: () => void;
  size?: "big" | "small";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`button button-secondary ${size === "big" ? "button-large" : ""}`}
    >
      {children}
    </button>
  );
}
