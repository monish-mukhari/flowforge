"use client";

import type { ReactNode } from "react";

export function PrimaryButton({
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
      className={`button button-primary ${size === "big" ? "button-large" : ""}`}
    >
      {children}
    </button>
  );
}
