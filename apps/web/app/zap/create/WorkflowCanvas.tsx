import { useRef, useState } from "react";
import { AppIcon } from "../../../components/AppIcon";
import type { DraftAction } from "./draft";
import type { AppOption } from "../../../lib/types";

type Point = { x: number; y: number };
export function layout(index: number): Point {
  const row = Math.floor(index / 3);
  return {
    x: 30 + 260 * (row % 2 ? 2 - (index % 3) : index % 3),
    y: 30 + 148 * row,
  };
}
export function WorkflowCanvas({
  actions,
  trigger,
  select,
  move,
  arrange,
}: {
  actions: DraftAction[];
  trigger?: AppOption;
  select: (i: number) => void;
  move: (i: number, p: Point) => void;
  arrange: () => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{
    index: number;
    origin: Point;
    start: Point;
    point: Point;
  }>();
  const nodes: DraftAction[] = [
    { key: -1, app: trigger, metadata: {} },
    ...actions,
  ];
  const points = nodes.map((n, i) =>
    drag?.index === i ? drag.point : { ...layout(i), ...n.editor },
  );
  const width = Math.max(820, ...points.map((p) => p.x + 255)),
    height = Math.max(520, ...points.map((p) => p.y + 145));
  return (
    <div className="relative">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span>
          Drag the handle to move a card. Numbers show execution order.
        </span>
        <button className="button button-secondary" onClick={arrange}>
          Auto layout
        </button>
      </div>
      <div
        className="h-[65vh] overflow-auto rounded border border-border-strong"
        ref={viewport}
      >
        <div className="relative" style={{ width, height }}>
          <svg
            className="absolute inset-0 text-secondary"
            width={width}
            height={height}
            aria-hidden="true"
          >
            {points.slice(1).map((point, i) => (
              <line
                key={i}
                x1={points[i]!.x + 110}
                y1={points[i]!.y + 52}
                x2={point.x + 110}
                y2={point.y + 52}
                stroke="currentColor"
                strokeWidth={2}
                strokeDasharray="5 4"
              />
            ))}
          </svg>
          {nodes.map((node, i) => {
            const point = points[i]!;
            return (
              <div
                key={node.key}
                style={{ left: point.x, top: point.y }}
                className="card absolute w-[220px] overflow-hidden shadow-sm"
              >
                <div className="flex items-center justify-between bg-surface-strong px-3 py-1 text-xs">
                  <span>
                    {i
                      ? node.editor?.disabled
                        ? "Disabled"
                        : "Action " + i
                      : "Trigger"}
                  </span>
                  {i > 0 && (
                    <button
                      className="cursor-grab touch-none px-2 py-1"
                      aria-label={"Move card " + i}
                      onPointerDown={(e) => {
                        e.currentTarget.setPointerCapture(e.pointerId);
                        setDrag({
                          index: i,
                          start: { x: e.clientX, y: e.clientY },
                          origin: point,
                          point,
                        });
                      }}
                      onPointerMove={(e) => {
                        if (drag?.index !== i) return;
                        const clamp = (n: number) =>
                          Math.min(5000, Math.max(0, Math.round(n)));
                        setDrag({
                          ...drag,
                          point: {
                            x: clamp(drag.origin.x + e.clientX - drag.start.x),
                            y: clamp(drag.origin.y + e.clientY - drag.start.y),
                          },
                        });
                      }}
                      onPointerUp={() => {
                        if (drag?.index === i) move(i - 1, drag.point);
                        setDrag(undefined);
                      }}
                      onPointerCancel={() => setDrag(undefined)}
                    >
                      Move
                    </button>
                  )}
                </div>
                <button
                  className="flex w-full items-center gap-3 bg-surface p-3 text-left"
                  onClick={() => select(i - 1)}
                >
                  <AppIcon app={node.app} />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">
                      {node.editor?.label || node.app?.name || "Choose an app"}
                    </div>
                    <div className="truncate text-xs text-secondary">
                      {node.editor?.note || node.metadata.event || "Configure"}
                    </div>
                  </div>
                </button>
              </div>
            );
          })}
        </div>
      </div>
      <svg
        aria-label="Workflow minimap"
        viewBox={"0 0 " + width + " " + height}
        className="absolute bottom-4 right-4 h-24 w-36 rounded border bg-surface p-1 shadow-sm"
      >
        {points.map((p, i) => (
          <rect
            key={i}
            x={p.x}
            y={p.y}
            width={220}
            height={104}
            rx={10}
            className="cursor-pointer fill-current text-secondary hover:text-accent-ink"
            onClick={() =>
              viewport.current?.scrollTo({
                top: p.y - 80,
                left: p.x - 80,
                behavior: "smooth",
              })
            }
          />
        ))}
      </svg>
    </div>
  );
}
