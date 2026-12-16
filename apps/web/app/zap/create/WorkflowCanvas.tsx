import { useEffect, useRef, useState } from "react";
import { Icon } from "../../../components/Icon";
import { NodeToolbar, type NodeCommand } from "./NodeToolbar";
import { AppIcon } from "../../../components/AppIcon";
import type { DraftAction } from "./draft";
import type { AppOption } from "../../../lib/types";

type Point = { x: number; y: number };
type View = Point & { scale: number };
const cardWidth = 220;
const cardHeight = 104;
export function layout(index: number): Point {
  return { x: 40 + (index % 5) * 300, y: 80 + Math.floor(index / 5) * 180 };
}
export function WorkflowCanvas({
  actions,
  trigger,
  select,
  move,
  arrange,
  add,
  disabled = false,
  activeIndex,
  command,
  toggleLayout,
}: {
  actions: DraftAction[];
  trigger?: AppOption;
  select: (i: number) => void;
  move: (i: number, p: Point) => void;
  arrange: () => void;
  add: () => void;
  disabled?: boolean;
  activeIndex?: number;
  command: (index: number, command: NodeCommand) => void;
  toggleLayout: () => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const pan = useRef<{ start: Point; origin: View }>();
  const [panning, setPanning] = useState(false);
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
  const points = nodes.map((node, index) =>
    drag?.index === index ? drag.point : { ...layout(index), ...node.editor },
  );
  const last = points.at(-1)!;
  const previousCount = useRef(actions.length);
  useEffect(() => {
    const added = actions.length > previousCount.current;
    previousCount.current = actions.length;
    const rect = viewport.current?.getBoundingClientRect();
    if (!added || !rect) return;
    const point = { ...layout(actions.length), ...actions.at(-1)?.editor };
    setView((current) => ({
      ...current,
      x: rect.width / 2 - (point.x + cardWidth / 2) * current.scale,
      y: rect.height / 2 - (point.y + cardHeight / 2) * current.scale,
    }));
  }, [actions]);
  // Keep the viewed location centered as the configuration panel resizes
  // the available canvas, including its animated transition.
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    let previous = element.getBoundingClientRect();
    const observer = new ResizeObserver(() => {
      const next = element.getBoundingClientRect();
      const dx = (next.width - previous.width) / 2;
      const dy = (next.height - previous.height) / 2;
      previous = next;
      if (dx || dy)
        setView((current) => ({
          ...current,
          x: current.x + dx,
          y: current.y + dy,
        }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const width = Math.max(
    820,
    ...points.map((point) => point.x + cardWidth + 100),
  );
  const height = Math.max(
    300,
    ...points.map((point) => point.y + cardHeight + 40),
  );

  function zoom(scale: number, anchor?: Point) {
    const rect = viewport.current?.getBoundingClientRect();
    if (!rect) return;
    const center = anchor ?? { x: rect.width / 2, y: rect.height / 2 };
    setView((current) => {
      const next = Math.min(2, Math.max(0.05, scale));
      return {
        x: center.x - ((center.x - current.x) * next) / current.scale,
        y: center.y - ((center.y - current.y) * next) / current.scale,
        scale: next,
      };
    });
  }
  // A non-passive listener allows trackpad pinch and wheel zoom without
  // scrolling the page. Ordinary two-finger scrolling pans the canvas.
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    function wheel(event: WheelEvent) {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        const rect = element!.getBoundingClientRect();
        zoom(viewRef.current.scale * Math.exp(-event.deltaY * 0.01), {
          x: event.clientX - rect.left,
          y: event.clientY - rect.top,
        });
      } else
        setView((current) => ({
          ...current,
          x: current.x - event.deltaX,
          y: current.y - event.deltaY,
        }));
    }
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);

  function fit() {
    const rect = viewport.current?.getBoundingClientRect();
    if (!rect) return;
    const left = Math.min(...points.map((point) => point.x)) - 32;
    const top = Math.min(...points.map((point) => point.y)) - 32;
    const right =
      Math.max(...points.map((point) => point.x + cardWidth + 80)) + 32;
    const bottom =
      Math.max(...points.map((point) => point.y + cardHeight)) + 32;
    const scale = Math.max(
      0.05,
      Math.min(1, rect.width / (right - left), rect.height / (bottom - top)),
    );
    setView({
      scale,
      x: (rect.width - (right - left) * scale) / 2 - left * scale,
      y: (rect.height - (bottom - top) * scale) / 2 - top * scale,
    });
  }
  function centerOn(point: Point) {
    const rect = viewport.current?.getBoundingClientRect();
    if (!rect) return;
    setView((current) => ({
      ...current,
      x: rect.width / 2 - (point.x + cardWidth / 2) * current.scale,
      y: rect.height / 2 - (point.y + cardHeight / 2) * current.scale,
    }));
  }
  return (
    <div className="relative min-w-0">
      <div
        ref={viewport}
        role="region"
        aria-label="Workflow canvas"
        className="relative h-[calc(100dvh-100px)] min-h-[420px] w-full overflow-hidden touch-none"
        style={{
          cursor: panning ? "grabbing" : "grab",
          backgroundImage:
            "radial-gradient(rgb(var(--border-strong) / .6) 1px, transparent 1px)",
          backgroundSize: 24 * view.scale + "px " + 24 * view.scale + "px",
          backgroundPosition: view.x + "px " + view.y + "px",
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 && event.button !== 1) return;
          if (
            (event.target as HTMLElement).closest("button,[data-canvas-node]")
          )
            return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          pan.current = {
            start: { x: event.clientX, y: event.clientY },
            origin: view,
          };
          setPanning(true);
        }}
        onPointerMove={(event) => {
          if (!pan.current) return;
          setView({
            ...pan.current.origin,
            x: pan.current.origin.x + event.clientX - pan.current.start.x,
            y: pan.current.origin.y + event.clientY - pan.current.start.y,
          });
        }}
        onPointerUp={() => {
          pan.current = undefined;
          setPanning(false);
        }}
        onPointerCancel={() => {
          pan.current = undefined;
          setPanning(false);
        }}
      >
        <div
          className="absolute left-0 top-0 origin-top-left"
          style={{
            width,
            height,
            transform:
              "translate(" +
              view.x +
              "px," +
              view.y +
              "px) scale(" +
              view.scale +
              ")",
          }}
        >
          <svg
            className="pointer-events-none absolute inset-0 text-secondary"
            width={width}
            height={height}
            aria-hidden="true"
          >
            {points.slice(1).map((point, index) => {
              const previous = points[index]!;
              const x1 = previous.x + cardWidth,
                y1 = previous.y + 52,
                x2 = point.x,
                y2 = point.y + 52;
              const bend = Math.max(40, Math.abs(x2 - x1) / 2);
              return (
                <path
                  key={index}
                  d={
                    "M " +
                    x1 +
                    " " +
                    y1 +
                    " C " +
                    (x1 + bend) +
                    " " +
                    y1 +
                    ", " +
                    (x2 - bend) +
                    " " +
                    y2 +
                    ", " +
                    x2 +
                    " " +
                    y2
                  }
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.5}
                />
              );
            })}
            <line
              x1={last.x + cardWidth}
              y1={last.y + 52}
              x2={last.x + cardWidth + 48}
              y2={last.y + 52}
              stroke="currentColor"
              strokeWidth={1.5}
            />
          </svg>
          {nodes.map((node, index) => {
            const point = points[index]!;
            return (
              <div
                key={node.key}
                data-canvas-node
                style={{ left: point.x, top: point.y }}
                className="group card absolute w-[220px] cursor-default shadow-sm hover:z-10 focus-within:z-10"
              >
                <div
                  className={
                    "absolute -top-10 left-0 pb-2 transition-opacity max-sm:pointer-events-auto max-sm:opacity-100 " +
                    (activeIndex === index - 1
                      ? "opacity-100"
                      : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100")
                  }
                >
                  <NodeToolbar
                    index={index - 1}
                    disabled={disabled}
                    inactive={!!node.editor?.disabled}
                    hasApp={!!node.app}
                    flow={node.app?.id === "flow-control"}
                    canDuplicate={actions.length < 25}
                    command={(value) => command(index - 1, value)}
                  />
                </div>
                <div className="flex items-center justify-between bg-surface-strong px-3 py-1 text-xs">
                  <span>
                    {index
                      ? node.editor?.disabled
                        ? "Disabled"
                        : "Action " + index
                      : "Trigger"}
                  </span>
                  {index > 0 && (
                    <button
                      type="button"
                      disabled={disabled}
                      className="cursor-grab touch-none px-2 py-1"
                      aria-label={"Move card " + index}
                      onPointerDown={(event) => {
                        event.stopPropagation();
                        event.currentTarget.setPointerCapture(event.pointerId);
                        setDrag({
                          index,
                          origin: point,
                          start: { x: event.clientX, y: event.clientY },
                          point,
                        });
                      }}
                      onPointerMove={(event) => {
                        if (drag?.index !== index) return;
                        const clamp = (n: number) =>
                          Math.min(5000, Math.max(0, Math.round(n)));
                        setDrag({
                          ...drag,
                          point: {
                            x: clamp(
                              drag.origin.x +
                                (event.clientX - drag.start.x) / view.scale,
                            ),
                            y: clamp(
                              drag.origin.y +
                                (event.clientY - drag.start.y) / view.scale,
                            ),
                          },
                        });
                      }}
                      onPointerUp={() => {
                        if (drag?.index === index) move(index - 1, drag.point);
                        setDrag(undefined);
                      }}
                      onPointerCancel={() => setDrag(undefined)}
                    >
                      <Icon name="grip" size={15} />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 bg-surface p-3 text-left"
                  onClick={() => select(index - 1)}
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
          <button
            type="button"
            aria-label="Add a new node"
            title="Add a new node (Shift + A)"
            disabled={disabled || actions.length >= 25}
            onClick={add}
            className="absolute flex h-8 w-8 items-center justify-center rounded-full border border-accent bg-surface text-xl text-accent-ink disabled:opacity-50"
            style={{ left: last.x + cardWidth + 48, top: last.y + 36 }}
          >
            +
          </button>
        </div>
      </div>
      <div className="absolute right-3 top-3 flex gap-1 rounded border border-border bg-surface p-1 shadow-sm">
        <button
          type="button"
          aria-label="Ordered list"
          title="Ordered list"
          className="button button-ghost"
          onClick={toggleLayout}
        >
          <Icon name="action" />
        </button>
        <button
          type="button"
          aria-label="Auto layout"
          title="Auto layout"
          className="button button-ghost"
          disabled={disabled}
          onClick={arrange}
        >
          <Icon name="layers" />
        </button>
      </div>
      <div
        className="absolute bottom-4 left-3 flex items-center gap-1 rounded border border-border bg-surface p-1 shadow-sm"
        role="group"
        aria-label="Canvas zoom controls"
      >
        <button
          type="button"
          className="button button-ghost"
          aria-label="Zoom out"
          onClick={() => zoom(view.scale / 1.2)}
        >
          −
        </button>
        <button
          type="button"
          className="button button-ghost min-w-16"
          aria-label="Reset zoom"
          onClick={() => zoom(1)}
        >
          {Math.round(view.scale * 100)}%
        </button>
        <button
          type="button"
          className="button button-ghost"
          aria-label="Zoom in"
          onClick={() => zoom(view.scale * 1.2)}
        >
          +
        </button>
        <button type="button" className="button button-ghost" onClick={fit}>
          Fit view
        </button>
      </div>
      <svg
        aria-label="Workflow minimap"
        viewBox={"0 0 " + width + " " + height}
        className="absolute bottom-4 right-3 h-16 w-20 rounded border border-border bg-surface p-1 shadow-sm sm:w-36"
      >
        {points.map((point, index) => (
          <rect
            key={index}
            x={point.x}
            y={point.y}
            width={cardWidth}
            height={cardHeight}
            rx={4}
            className="cursor-pointer fill-current text-secondary hover:text-accent-ink"
            role="button"
            tabIndex={0}
            aria-label={"Center " + (index ? "action " + index : "trigger")}
            onClick={() => centerOn(point)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                centerOn(point);
              }
            }}
          />
        ))}
      </svg>
    </div>
  );
}
