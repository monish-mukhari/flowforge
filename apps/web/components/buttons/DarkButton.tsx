"use client";

import type { ReactNode } from "react";

export function DarkButton({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className={"button button-primary"}>
      {children}
    </button>
  );
}
