import { skippedSteps } from "@repo/connectors/catalog";
import type { ZapRunStep } from "@prisma/client";
import { HttpError } from "./errors";

type Checkpoint = Pick<
  ZapRunStep,
  | "id"
  | "status"
  | "sortingOrder"
  | "sourceOrder"
  | "actionType"
  | "input"
  | "output"
  | "iteration"
  | "loopOrder"
>;
const eventOf = (step: Checkpoint | undefined) =>
  step?.actionType === "flow-control"
    ? (step.input as { event?: string } | null)?.event
    : undefined;

// Preserve completed checkpoints before the selected step. A loop that is
// about to run again needs its original body, not all previous iterations.
export function restartPlan<T extends Checkpoint>(
  source: T[],
  id: string | undefined,
) {
  const stage = source.findIndex((s) => s.id === id);
  const selected = source[stage];
  if (
    !selected ||
    !["FAILED", "DEAD_LETTER", "SUCCEEDED"].includes(selected.status) ||
    source.some(
      (s, i) =>
        s.sortingOrder !== i ||
        (i < stage &&
          !["SKIPPED", "SUCCEEDED"].includes(s.status) &&
          !(s.status === "FAILED" && eventOf(source[i + 1]) === "catch")),
    )
  )
    throw new HttpError(
      409,
      "INVALID_STAGE",
      "Choose an executed step with a complete history.",
    );
  const steps = source
    .filter(
      (s) => s.loopOrder === null || s.loopOrder < stage || s.iteration === 0,
    )
    .map((s, sortingOrder) => ({
      ...s,
      sortingOrder,
      ...(s.loopOrder !== null && s.loopOrder >= stage
        ? { iteration: null, loopOrder: null }
        : {}),
    }));
  const skip = new Set<number>();
  for (const step of steps.slice(0, stage)) {
    if (
      step.status !== "SUCCEEDED" ||
      !["if", "switch", "catch", "filter"].includes(eventOf(step) ?? "")
    )
      continue;
    const output = step.output as Record<string, unknown>;
    for (const position of skippedSteps(steps, step.sortingOrder, output))
      skip.add(position);
  }
  return { stage, steps, skip };
}
