import { actionEvent, connectorDefinition } from "@repo/connectors/catalog";
import type { RunStep, WorkflowRun } from "./types";

export type StepDisplayState = RunStep["status"] | "BLOCKED";
export const TRIGGER_NODE = "run-trigger";
export const NODE_WIDTH = 224;
export const NODE_HEIGHT = 104;
const GAP_X = 64;
const GAP_Y = 48;
export const stateLabels: Record<StepDisplayState, string> = {
  SKIPPED: "Skipped",
  PENDING: "Waiting",
  RUNNING: "Running",
  RETRY_SCHEDULED: "Retry scheduled",
  SUCCEEDED: "Succeeded",
  FAILED: "Failed",
  DEAD_LETTER: "Retries exhausted",
  BLOCKED: "Not run",
};

export function orderedSteps(run: WorkflowRun) {
  return [...run.steps].sort((a, b) => a.sortingOrder - b.sortingOrder);
}
export function stepState(step: RunStep, run: WorkflowRun): StepDisplayState {
  if (
    step.status !== "PENDING" ||
    !["FAILED", "DEAD_LETTER"].includes(run.status)
  )
    return step.status;
  return run.steps.some(
    (other) =>
      other.sortingOrder < step.sortingOrder &&
      ["FAILED", "DEAD_LETTER"].includes(other.status),
  )
    ? "BLOCKED"
    : "PENDING";
}
export function stepName(step: RunStep) {
  return (
    (step.iteration != null ? "Item " + (step.iteration + 1) + " / " : "") +
    (actionEvent(step.actionType, step.input)?.label ??
      (step.actionType === "ai"
        ? "Generate text"
        : (connectorDefinition(step.actionType)?.name ?? step.actionType)))
  );
}
export function appName(key: string) {
  return connectorDefinition(key)?.name ?? key;
}
export function triggerInfo(run: WorkflowRun) {
  const key = run.definitionSnapshot?.trigger?.availableTriggerId;
  const definition = key ? connectorDefinition(key) : undefined;
  const event = run.definitionSnapshot?.trigger?.triggerMetadata?.event;
  return {
    key: key ?? "webhook",
    name: definition?.name ?? "Trigger",
    event:
      definition?.trigger?.events.find((item) => item.value === event)?.label ??
      "Trigger received",
  };
}
function timestamp(value?: string | null) {
  const number = value ? Date.parse(value) : NaN;
  return Number.isFinite(number) ? number : null;
}
export function stepDuration(step: RunStep, now: number) {
  const starts = step.attempts
    .map((item) => timestamp(item.startedAt))
    .filter((value): value is number => value !== null);
  const start =
    timestamp(step.startedAt) ?? (starts.length ? Math.min(...starts) : null);
  if (start === null) return null;
  const completions = step.attempts
    .map((item) => timestamp(item.completedAt))
    .filter((value): value is number => value !== null);
  const end =
    timestamp(step.completedAt) ??
    (["RUNNING", "RETRY_SCHEDULED"].includes(step.status)
      ? now
      : completions.length
        ? Math.max(...completions)
        : null);
  return end === null ? null : Math.max(0, end - start);
}
export function elapsedLabel(ms: number | null) {
  if (ms === null) return "—";
  const seconds = Math.floor(ms / 1000);
  if (seconds < 1) return "<1s";
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
}

/** The runner executes actions sequentially. The folded layout preserves that order. */
export function graphLayout(count: number, viewportWidth: number) {
  const columns = Math.max(
    1,
    Math.min(
      4,
      Math.floor((viewportWidth - 48 + GAP_X) / (NODE_WIDTH + GAP_X)),
    ),
  );
  const nodes = Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / columns);
    const column = row % 2 ? columns - 1 - (index % columns) : index % columns;
    return {
      x: 24 + column * (NODE_WIDTH + GAP_X),
      y: 28 + row * (NODE_HEIGHT + GAP_Y),
    };
  });
  const width =
    48 +
    Math.min(columns, count) * NODE_WIDTH +
    Math.max(0, Math.min(columns, count) - 1) * GAP_X;
  const height =
    56 +
    Math.ceil(count / columns) * NODE_HEIGHT +
    Math.max(0, Math.ceil(count / columns) - 1) * GAP_Y;
  return { nodes, width, height, columns };
}
export function connectorPath(
  from: { x: number; y: number },
  to: { x: number; y: number },
) {
  if (from.y !== to.y)
    return `M ${from.x + NODE_WIDTH / 2} ${from.y + NODE_HEIGHT} V ${to.y}`;
  const forward = to.x > from.x;
  return `M ${from.x + (forward ? NODE_WIDTH : 0)} ${from.y + NODE_HEIGHT / 2} H ${to.x + (forward ? 0 : NODE_WIDTH)}`;
}
