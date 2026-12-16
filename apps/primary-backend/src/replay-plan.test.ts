import { expect, it } from "vitest";
import { restartPlan } from "./replay-plan";
function steps(events: string[]) {
  return events.map((event, i) => ({
    id: String(i),
    sortingOrder: i,
    actionType: event === "work" ? "math" : "flow-control",
    input: { event },
    output: { matched: true },
    status: "SUCCEEDED" as const,
    iteration: null as number | null,
    loopOrder: null as number | null,
    sourceOrder: null as number | null,
  }));
}
it("keeps a branch selected by an earlier step and reevaluates later branches", () => {
  const source = steps([
    "if",
    "work",
    "else",
    "work",
    "end",
    "if",
    "work",
    "else",
    "work",
    "end",
  ]);
  const plan = restartPlan(source, "1");
  expect([...plan.skip]).toEqual([2, 3]);
  expect([...restartPlan(source, "0").skip]).toEqual([]);
});
it("collapses only the loops whose head will run again", () => {
  const source = steps(["each", "work", "work", "end", "work"]);
  Object.assign(source[1]!, { iteration: 0, loopOrder: 0 });
  Object.assign(source[2]!, { iteration: 1, loopOrder: 0, sourceOrder: 1 });
  Object.assign(source[3]!, { sourceOrder: 2 });
  Object.assign(source[4]!, { sourceOrder: 3 });
  const plan = restartPlan(source, "0");
  expect(plan.steps.map((s) => s.sortingOrder)).toEqual([0, 1, 2, 3]);
  expect(plan.steps[1]?.iteration).toBeNull();
  expect(restartPlan(source, "2").steps).toEqual(source);
  expect(() => restartPlan(source, "absent")).toThrow("executed step");
});
