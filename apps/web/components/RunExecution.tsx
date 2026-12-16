"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Ban,
  Check,
  Circle,
  CircleX,
  Clock3,
  Expand,
  LoaderCircle,
  LocateFixed,
  Minus,
  Plus,
} from "lucide-react";
import { AppIcon } from "./AppIcon";
import type { WorkflowRun } from "../lib/types";
import {
  appName,
  connectorPath,
  elapsedLabel,
  graphLayout,
  NODE_HEIGHT,
  NODE_WIDTH,
  orderedSteps,
  stateLabels,
  stepDuration,
  stepName,
  stepState,
  TRIGGER_NODE,
  triggerInfo,
  type StepDisplayState,
} from "../lib/run-graph";
import styles from "./RunExecution.module.css";

function StateIcon({ state }: { state: StepDisplayState }) {
  const Icon =
    state === "SUCCEEDED"
      ? Check
      : state === "RUNNING"
        ? LoaderCircle
        : state === "RETRY_SCHEDULED"
          ? Clock3
          : state === "BLOCKED" || state === "SKIPPED"
            ? Ban
            : ["FAILED", "DEAD_LETTER"].includes(state)
              ? CircleX
              : Circle;
  return (
    <Icon
      size={14}
      aria-hidden="true"
      className={state === "RUNNING" ? styles.spin : undefined}
    />
  );
}

export function RunExecution({ run }: { run: WorkflowRun }) {
  const [selection, setSelection] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(960);
  const [follow, setFollow] = useState(true);
  const [fullscreenError, setFullscreenError] = useState("");
  const viewport = useRef<HTMLDivElement>(null);
  const graph = useRef<HTMLElement>(null);
  const drag = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const id = useId().replaceAll(":", "");
  const steps = useMemo(() => orderedSteps(run), [run]);
  const active = steps.find((step) =>
    ["RUNNING", "RETRY_SCHEDULED"].includes(step.status),
  );
  const failed = steps.find((step) =>
    ["FAILED", "DEAD_LETTER"].includes(step.status),
  );
  const selectedId =
    selection === TRIGGER_NODE || steps.some((step) => step.id === selection)
      ? selection!
      : (active?.id ?? failed?.id ?? steps[0]?.id ?? TRIGGER_NODE);
  const selected = steps.find((step) => step.id === selectedId);
  const live = ["QUEUED", "RUNNING"].includes(run.status);
  const trigger = triggerInfo(run);
  const succeeded = steps.filter((step) => step.status === "SUCCEEDED").length;
  const skipped = steps.filter((step) => step.status === "SKIPPED").length;
  const nodes = [
    {
      id: TRIGGER_NODE,
      key: trigger.key,
      name: trigger.name,
      title: trigger.event,
      state: "SUCCEEDED" as StepDisplayState,
      time: "Received",
      detail: "Trigger",
      number: 0,
    },
    ...steps.map((step) => ({
      id: step.id,
      key: step.actionType,
      name: appName(step.actionType),
      title: stepName(step),
      state: stepState(step, run),
      time: elapsedLabel(stepDuration(step, now)),
      detail: step.attemptCount
        ? `Attempt ${step.attemptCount} of ${step.maxAttempts}`
        : "Waiting to start",
      number: step.sortingOrder + 1,
    })),
  ];
  const layout = graphLayout(nodes.length, width);

  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [live]);
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) =>
      setWidth(entries[0]?.contentRect.width ?? element.clientWidth),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!follow || !active || !viewport.current) return;
    const index = steps.findIndex((step) => step.id === active.id) + 1;
    const point = graphLayout(steps.length + 1, width).nodes[index];
    if (!point) return;
    viewport.current.scrollTo({
      left: Math.max(
        0,
        (point.x + NODE_WIDTH / 2) * zoom - viewport.current.clientWidth / 2,
      ),
      top: Math.max(
        0,
        (point.y + NODE_HEIGHT / 2) * zoom - viewport.current.clientHeight / 2,
      ),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  }, [active, follow, steps, width, zoom]);

  function select(nodeId: string) {
    setSelection(nodeId);
    setFollow(false);
  }
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (graph.current?.requestFullscreen)
        await graph.current.requestFullscreen();
      else throw new Error("unsupported");
      setFullscreenError("");
    } catch {
      setFullscreenError(
        "Fullscreen is unavailable in this browser. You can still zoom and scroll the graph.",
      );
    }
  }
  const latestAttempt = selected?.attempts.at(-1);
  const selectedState = selected ? stepState(selected, run) : "SUCCEEDED";

  return (
    <div className={styles.execution}>
      <section
        ref={graph}
        className={styles.graph}
        aria-label="Workflow execution graph"
      >
        <div className={styles.toolbar}>
          <div>
            <div className={styles.eyebrow}>Execution map</div>
            <div className={styles.summary} aria-live="polite">
              <strong>
                {succeeded} of {steps.length} steps succeeded
                {skipped > 0 && ", " + skipped + " skipped"}
              </strong>
              {live && (
                <span className={styles.live}>
                  <span /> Live · refreshes every 5s
                </span>
              )}
            </div>
          </div>
          <div className={styles.controls}>
            {active && (
              <button
                type="button"
                aria-pressed={follow}
                onClick={() => {
                  setFollow(!follow);
                  setSelection(null);
                }}
                title="Keep the active step in view"
              >
                <LocateFixed size={15} />
                <span>Follow active</span>
              </button>
            )}
            <div className={styles.zoomControls}>
              <button
                type="button"
                aria-label="Zoom out"
                disabled={zoom <= 0.5}
                onClick={() =>
                  setZoom((value) =>
                    Math.max(0.5, Math.round((value - 0.1) * 10) / 10),
                  )
                }
              >
                <Minus size={15} />
              </button>
              <button
                type="button"
                aria-label="Reset graph zoom"
                onClick={() => setZoom(1)}
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                aria-label="Zoom in"
                disabled={zoom >= 1.5}
                onClick={() =>
                  setZoom((value) =>
                    Math.min(1.5, Math.round((value + 0.1) * 10) / 10),
                  )
                }
              >
                <Plus size={15} />
              </button>
            </div>
            <button
              type="button"
              aria-label="Fit graph to view"
              onClick={() => {
                const availableHeight =
                  document.fullscreenElement === graph.current
                    ? (viewport.current?.clientHeight ?? 484)
                    : 484;
                setZoom(
                  Math.min(
                    1,
                    Math.max(
                      0.5,
                      Math.min(
                        (width - 8) / layout.width,
                        availableHeight / layout.height,
                      ),
                    ),
                  ),
                );
              }}
            >
              Fit
            </button>
            <button
              type="button"
              aria-label="Toggle graph fullscreen"
              onClick={toggleFullscreen}
            >
              <Expand size={15} />
            </button>
          </div>
        </div>
        <div
          className={styles.progress}
          role="progressbar"
          aria-label="Successful workflow steps"
          aria-valuemin={0}
          aria-valuemax={Math.max(1, steps.length)}
          aria-valuenow={succeeded + skipped}
        >
          <span
            style={{
              width: `${steps.length ? ((succeeded + skipped) / steps.length) * 100 : 0}%`,
            }}
          />
        </div>
        {fullscreenError && (
          <p className={styles.graphMessage} role="status">
            {fullscreenError}
          </p>
        )}
        <div
          ref={viewport}
          className={styles.viewport}
          onPointerDown={(event) => {
            if (
              event.pointerType !== "mouse" ||
              event.button !== 0 ||
              (event.target as HTMLElement).closest("button")
            )
              return;
            drag.current = {
              x: event.clientX,
              y: event.clientY,
              left: event.currentTarget.scrollLeft,
              top: event.currentTarget.scrollTop,
            };
            setFollow(false);
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (drag.current) {
              event.currentTarget.scrollLeft =
                drag.current.left + drag.current.x - event.clientX;
              event.currentTarget.scrollTop =
                drag.current.top + drag.current.y - event.clientY;
            }
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
        >
          <div
            style={{
              width: layout.width * zoom,
              height: layout.height * zoom,
              margin: "0 auto",
            }}
          >
            <div
              className={styles.canvas}
              style={{
                width: layout.width,
                height: layout.height,
                transform: `scale(${zoom})`,
              }}
            >
              <svg
                className={styles.edges}
                width={layout.width}
                height={layout.height}
                aria-hidden="true"
              >
                <defs>
                  <marker
                    id={`arrow-${id}`}
                    markerWidth="7"
                    markerHeight="7"
                    refX="5"
                    refY="3.5"
                    orient="auto"
                  >
                    <path
                      d="M 0 0 L 6 3.5 L 0 7"
                      fill="none"
                      stroke="context-stroke"
                      strokeWidth="1.3"
                    />
                  </marker>
                </defs>
                {nodes.slice(1).map((node, index) => (
                  <g
                    key={node.id}
                    data-state={node.state}
                    className={styles.edge}
                  >
                    <path
                      d={connectorPath(
                        layout.nodes[index]!,
                        layout.nodes[index + 1]!,
                      )}
                      markerEnd={`url(#arrow-${id})`}
                    />
                  </g>
                ))}
              </svg>
              {nodes.map((node, index) => (
                <button
                  key={node.id}
                  type="button"
                  data-state={node.state}
                  aria-pressed={selectedId === node.id}
                  aria-controls={`inspector-${id}`}
                  aria-label={`${node.number ? `Step ${node.number}` : "Trigger"}: ${node.name}, ${node.title}, ${stateLabels[node.state]}`}
                  className={styles.node}
                  style={{
                    left: layout.nodes[index]!.x,
                    top: layout.nodes[index]!.y,
                    width: NODE_WIDTH,
                    height: NODE_HEIGHT,
                  }}
                  onClick={() => select(node.id)}
                  onKeyDown={(event) => {
                    const target =
                      event.key === "ArrowRight" || event.key === "ArrowDown"
                        ? index + 1
                        : event.key === "ArrowLeft" || event.key === "ArrowUp"
                          ? index - 1
                          : event.key === "Home"
                            ? 0
                            : event.key === "End"
                              ? nodes.length - 1
                              : -1;
                    if (target < 0 || target >= nodes.length) return;
                    event.preventDefault();
                    select(nodes[target]!.id);
                    event.currentTarget.parentElement
                      ?.querySelectorAll<HTMLButtonElement>(
                        `button.${styles.node}`,
                      )
                      [target]?.focus();
                  }}
                >
                  <span className={styles.nodeTop}>
                    <AppIcon
                      app={{ id: node.key, name: node.name }}
                      size="sm"
                    />
                    <span className={styles.nodeApp}>{node.name}</span>
                    <span className={styles.nodeNumber}>
                      {node.number
                        ? String(node.number).padStart(2, "0")
                        : "TRIGGER"}
                    </span>
                  </span>
                  <span className={styles.nodeTitle} title={node.title}>
                    {node.title}
                  </span>
                  <span className={styles.nodeBottom}>
                    <span className={styles.state}>
                      <StateIcon state={node.state} />
                      {stateLabels[node.state]}
                    </span>
                    <span className={styles.duration}>{node.time}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className={styles.legend}>
          <span>
            <i data-state="SUCCEEDED" />
            Succeeded
          </span>
          <span>
            <i data-state="RUNNING" />
            Running
          </span>
          <span>
            <i data-state="RETRY_SCHEDULED" />
            Retrying
          </span>
          <span>
            <i data-state="FAILED" />
            Failed
          </span>
          <span>
            <i data-state="PENDING" />
            Waiting
          </span>
          <span className={styles.hint}>
            Click a step to inspect · Drag to pan
          </span>
        </div>
      </section>

      <button
        type="button"
        className="button button-secondary my-3 text-xs"
        onClick={() => {
          const report = {
            id: run.id,
            status: run.status,
            steps: steps.map(
              ({
                actionType,
                sortingOrder,
                status,
                attemptCount,
                startedAt,
                completedAt,
                lastError,
              }) => ({
                actionType,
                sortingOrder,
                status,
                attemptCount,
                startedAt,
                completedAt,
                lastError,
              }),
            ),
          };
          const url = URL.createObjectURL(
            new Blob([JSON.stringify(report, null, 2)], {
              type: "application/json",
            }),
          );
          const link = document.createElement("a");
          link.href = url;
          link.download = "run-" + run.id + ".json";
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }}
      >
        Download execution log
      </button>
      <div className={styles.inspector} id={`inspector-${id}`}>
        <nav className={styles.stepList} aria-label="Run steps">
          <div className={styles.listHeading}>
            All steps <span>{steps.length}</span>
          </div>
          {nodes.map((node) => (
            <button
              key={node.id}
              type="button"
              data-state={node.state}
              aria-current={selectedId === node.id ? "step" : undefined}
              onClick={() => select(node.id)}
            >
              <span className={styles.state}>
                <StateIcon state={node.state} />
              </span>
              <span className={styles.listText}>
                <strong>
                  {node.number ? `${node.number}. ` : ""}
                  {node.name}
                </strong>
                <small>{node.title}</small>
              </span>
              <span className={styles.listTime}>{node.time}</span>
            </button>
          ))}
        </nav>
        <section className={styles.detail} aria-label="Selected step details">
          <header className={styles.detailHeading}>
            <div>
              <div className={styles.eyebrow}>
                {selected
                  ? `Step ${selected.sortingOrder + 1} · ${appName(selected.actionType)}`
                  : trigger.name}
              </div>
              <h3>{selected ? stepName(selected) : "Trigger payload"}</h3>
            </div>
            <span className={styles.stateBadge} data-state={selectedState}>
              <StateIcon state={selectedState} />
              {selected ? stateLabels[selectedState] : "Received"}
            </span>
          </header>
          {selected ? (
            <>
              <div className={styles.facts}>
                <span>
                  Elapsed{" "}
                  <strong>{elapsedLabel(stepDuration(selected, now))}</strong>
                </span>
                <span>
                  Attempts{" "}
                  <strong>
                    {selected.attemptCount} / {selected.maxAttempts}
                  </strong>
                </span>
                {selected.status === "RETRY_SCHEDULED" && (
                  <span>
                    Next attempt{" "}
                    <strong>
                      {new Date(selected.nextAttemptAt).toLocaleTimeString()}
                    </strong>
                  </span>
                )}
              </div>
              {selectedState === "SKIPPED" && (
                <p className={styles.pendingMessage}>
                  {run.status === "CANCELLED"
                    ? "This action did not run."
                    : "This action was skipped by a workflow condition."}
                </p>
              )}
              {selectedState === "BLOCKED" && (
                <p className={styles.pendingMessage}>
                  This step did not run because an earlier step failed.
                </p>
              )}
              {selected.status === "PENDING" && selectedState !== "BLOCKED" && (
                <p className={styles.pendingMessage}>
                  {run.status === "WAITING_APPROVAL"
                    ? "Waiting for administrator approval."
                    : Date.parse(selected.nextAttemptAt) > Date.now()
                      ? "Scheduled for " +
                        new Date(selected.nextAttemptAt).toLocaleString()
                      : "Waiting for the preceding steps to finish."}
                </p>
              )}
              {(selected.lastError || latestAttempt?.errorMessage) && (
                <p className={styles.error} role="status">
                  {selected.lastError ?? latestAttempt?.errorMessage}
                </p>
              )}
              <div className={styles.dataGrid}>
                <RunJson label="Input template" value={selected.input} />
                <RunJson label="Output" value={selected.output} />
              </div>
              {selected.attempts.length > 0 && (
                <details className={styles.attempts}>
                  <summary>
                    Attempt history ({selected.attempts.length})
                  </summary>
                  {selected.attempts.map((attempt) => (
                    <div className={styles.attempt} key={attempt.id}>
                      <strong>Attempt {attempt.attemptNumber}</strong>
                      <span>
                        {attempt.status.toLowerCase().replaceAll("_", " ")}
                      </span>
                      <time>
                        {new Date(attempt.startedAt).toLocaleTimeString()}
                      </time>
                      {attempt.errorMessage && (
                        <p className={styles.error}>{attempt.errorMessage}</p>
                      )}
                    </div>
                  ))}
                </details>
              )}
            </>
          ) : (
            <RunJson label="Trigger payload" value={run.metadata} />
          )}
        </section>
      </div>
    </div>
  );
}

function RunJson({ label, value }: { label: string; value: unknown }) {
  const signature =
    value &&
    typeof value === "object" &&
    "signature" in value &&
    typeof value.signature === "string"
      ? value.signature
      : null;
  return (
    <div className={styles.json}>
      <h4>{label}</h4>
      <pre>
        {value == null ? "No output yet" : JSON.stringify(value, null, 2)}
      </pre>
      {signature && (
        <a
          className="text-xs text-accent-ink hover:underline"
          href={`https://explorer.solana.com/tx/${encodeURIComponent(signature)}?cluster=devnet`}
          target="_blank"
          rel="noreferrer"
        >
          View transfer on Solana Explorer
        </a>
      )}
    </div>
  );
}
