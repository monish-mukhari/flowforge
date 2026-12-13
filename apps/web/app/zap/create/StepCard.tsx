import { type DragEvent } from "react";
import { AppIcon } from "../../../components/AppIcon";
import type { AppOption } from "../../../lib/types";

export function StepCard({
  number,
  label,
  title,
  description,
  app,
  active,
  complete,
  reviewStatus,
  onClick,
  onRemove,
  draggable = false,
  onDragStart,
  onDragEnd,
  onMove,
}: {
  number: number;
  label: string;
  title: string;
  description: string;
  app?: AppOption;
  active: boolean;
  complete: boolean;
  reviewStatus?: "passed" | "skipped";
  onClick: () => void;
  onRemove?: () => void;
  draggable?: boolean;
  onDragStart?: (event: DragEvent<HTMLButtonElement>) => void;
  onDragEnd?: () => void;
  onMove?: (direction: -1 | 1) => void;
}) {
  return (
    <button
      onClick={onClick}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onKeyDown={(event) => {
        if (!onMove || !event.altKey) return;
        if (event.key === "ArrowUp") {
          event.preventDefault();
          onMove(-1);
        }
        if (event.key === "ArrowDown") {
          event.preventDefault();
          onMove(1);
        }
      }}
      className={`soft-shadow relative flex w-full items-center gap-4 rounded-lg border-2 bg-surface p-5 text-left transition ${active ? "border-accent ring-4 ring-accent-soft" : "border-border-strong hover:border-subtle"}`}
      aria-keyshortcuts={draggable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
    >
      {draggable && (
        <span
          className="cursor-grab select-none text-xl leading-none text-subtle active:cursor-grabbing"
          title="Drag to reorder. You can also press Alt + Up or Alt + Down."
          aria-hidden="true"
        >
          ⠿
        </span>
      )}
      <AppIcon app={app} size="lg" />
      <div className="min-w-0 flex-1">
        <div className="text-xs font-medium uppercase tracking-[0.14em] text-subtle">
          {number}. {label}
        </div>
        <div className="mt-1 truncate text-lg font-medium">{title}</div>
        <div className="mt-1 truncate text-sm text-secondary">
          {description}
        </div>
      </div>
      <span
        className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-medium ${complete && reviewStatus !== "skipped" ? "bg-success-soft text-success" : "bg-accent-soft text-accent-ink"}`}
      >
        {complete ? (reviewStatus === "skipped" ? "—" : "✓") : "!"}
      </span>
      {onRemove && (
        <span
          onClick={(event) => {
            event.stopPropagation();
            onRemove();
          }}
          className="border border-border bg-surface absolute -right-3 -top-3 flex h-7 w-7 items-center justify-center rounded-full border-border-strong text-sm text-subtle hover:text-danger"
        >
          ×
        </span>
      )}
    </button>
  );
}

export function InsertLine({ onInsert }: { onInsert: () => void }) {
  return (
    <div className="group relative mx-auto flex h-12 w-full items-center justify-center">
      <div className="absolute h-full w-0.5 bg-subtle" />
      <button
        type="button"
        onClick={onInsert}
        className="relative z-10 flex h-7 w-7 items-center justify-center rounded-full border border-subtle bg-surface text-lg leading-none text-secondary opacity-0 shadow-sm transition hover:border-accent hover:text-accent-ink focus:opacity-100 group-hover:opacity-100"
        aria-label="Insert an action here"
      >
        +
      </button>
    </div>
  );
}
