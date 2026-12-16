import { expect, it } from "vitest";
import { resumeStage } from "./resume-run";
const steps = (...states: string[]) =>
  states.map((status, sortingOrder) => ({ sortingOrder, status }));
it("starts at the failed action and respects skipped branches", () => {
  expect(
    resumeStage(
      steps("SUCCEEDED", "SKIPPED", "DEAD_LETTER", "SKIPPED", "PENDING"),
    ),
  ).toBe(2);
  expect(resumeStage(steps("FAILED", "PENDING"))).toBe(0);
});
it("rejects missing, ambiguous and inconsistent failures", () => {
  for (const invalid of [
    [],
    ["PENDING", "FAILED"],
    ["FAILED", "FAILED"],
    ["FAILED", "SUCCEEDED"],
    ["SUCCEEDED"],
  ])
    expect(() => resumeStage(steps(...invalid))).toThrow();
});
