import { HttpError } from "./errors";

export function resumeStage(
  steps: ReadonlyArray<{ sortingOrder: number; status: string }>,
) {
  const failed = steps.filter((s) =>
    ["FAILED", "DEAD_LETTER"].includes(s.status),
  );
  const stage = failed[0]?.sortingOrder;
  if (
    stage === undefined ||
    failed.length !== 1 ||
    steps.some(
      (s, i) =>
        s.sortingOrder !== i ||
        (i < stage && !["SUCCEEDED", "SKIPPED"].includes(s.status)) ||
        (i > stage && !["PENDING", "SKIPPED"].includes(s.status)),
    )
  )
    throw new HttpError(
      409,
      "INVALID_RESUME",
      "Cannot identify a single failed step with complete prior results.",
    );
  return stage;
}
