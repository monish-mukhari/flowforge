"use client";

import type { ReactNode } from "react";

export function LinkButton({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className={"button button-ghost"}>
      {children}
    </button>
  );
}
