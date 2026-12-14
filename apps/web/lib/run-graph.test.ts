import { describe, expect, it } from "vitest";
import {
  connectorPath,
  graphLayout,
  NODE_HEIGHT,
  NODE_WIDTH,
  orderedSteps,
  stepDuration,
  stepName,
  stepState,
  triggerInfo,
} from "./run-graph";
import type { RunStep, WorkflowRun } from "./types";

const step = (overrides: Partial<RunStep> = {}): RunStep => ({
  id: "step-1",
  sortingOrder: 0,
  actionType: "linear",
  connectorVersion: 1,
  input: { event: "create_issue" },
  output: null,
  status: "PENDING",
  attemptCount: 0,
  maxAttempts: 3,
  nextAttemptAt: "2026-12-14T10:00:00Z",
  lastError: null,
  attempts: [],
  ...overrides,
});
const run = (
  steps: RunStep[],
  status: WorkflowRun["status"] = "RUNNING",
): WorkflowRun => ({
  id: "run-1",
  status,
  metadata: {},
  lastError: null,
  replayOfId: null,
  createdAt: "2026-12-14T10:00:00Z",
  startedAt: "2026-12-14T10:00:00Z",
  completedAt: null,
  workflowVersion: { version: 1 },
  steps,
});

describe("execution graph", () => {
  it("uses recorded ordering without mutating run data or inventing parallel edges", () => {
    const first = step(),
      second = step({ id: "step-2", sortingOrder: 1 });
    const source = run([second, first]);
    expect(orderedSteps(source)).toEqual([first, second]);
    expect(source.steps[0]).toBe(second);
    const layout = graphLayout(9, 960);
    expect(layout.columns).toBe(3);
    expect(layout.nodes[2]!.x).toBe(layout.nodes[3]!.x);
    expect(layout.nodes[4]!.x).toBeLessThan(layout.nodes[3]!.x);
    expect(connectorPath(layout.nodes[2]!, layout.nodes[3]!)).toBe(
      `M ${layout.nodes[2]!.x + NODE_WIDTH / 2} ${layout.nodes[2]!.y + NODE_HEIGHT} V ${layout.nodes[3]!.y}`,
    );
  });
  it("keeps narrow screens in one column and all nodes within canvas bounds", () => {
    for (const width of [320, 768, 1440]) {
      const layout = graphLayout(14, width);
      expect(
        layout.nodes.every(
          (node) =>
            node.x >= 0 &&
            node.x + NODE_WIDTH <= layout.width &&
            node.y + NODE_HEIGHT <= layout.height,
        ),
      ).toBe(true);
    }
    expect(graphLayout(14, 320).columns).toBe(1);
  });
  it("marks downstream pending steps as not run only after a terminal run failure", () => {
    const failed = step({ status: "DEAD_LETTER" }),
      waiting = step({ id: "step-2", sortingOrder: 1 });
    expect(stepState(waiting, run([failed, waiting], "DEAD_LETTER"))).toBe(
      "BLOCKED",
    );
    expect(stepState(waiting, run([failed, waiting]))).toBe("PENDING");
    expect(stepState(failed, run([failed, waiting], "DEAD_LETTER"))).toBe(
      "DEAD_LETTER",
    );
  });
  it("does not block earlier waiting steps or relabel recorded successes", () => {
    const waiting = step(),
      failed = step({ id: "step-2", sortingOrder: 1, status: "FAILED" });
    expect(stepState(waiting, run([waiting, failed], "FAILED"))).toBe(
      "PENDING",
    );
    const succeeded = step({ status: "SUCCEEDED" });
    expect(stepState(succeeded, run([succeeded, failed], "FAILED"))).toBe(
      "SUCCEEDED",
    );
  });
  it("uses step timestamps for full elapsed time including retries, and freezes completed time", () => {
    const startedAt = "2026-12-14T10:00:00Z",
      completedAt = "2026-12-14T10:02:00Z";
    expect(
      stepDuration(
        step({ status: "RUNNING", startedAt }),
        Date.parse(completedAt),
      ),
    ).toBe(120000);
    expect(
      stepDuration(
        step({ status: "SUCCEEDED", startedAt, completedAt }),
        Date.parse("2026-12-15"),
      ),
    ).toBe(120000);
    expect(stepDuration(step(), Date.now())).toBeNull();
  });
  it("falls back to attempt timestamps for older API responses", () => {
    const old = step({
      status: "SUCCEEDED",
      attempts: [
        {
          id: "attempt",
          attemptNumber: 1,
          status: "SUCCEEDED",
          workerId: "worker",
          errorCode: null,
          errorMessage: null,
          output: null,
          startedAt: "2026-12-14T10:00:00Z",
          completedAt: "2026-12-14T10:00:05Z",
        },
      ],
    });
    expect(stepDuration(old, Date.now())).toBe(5000);
  });
  it("resolves human-readable labels from the saved run rather than current workflow state", () => {
    expect(stepName(step())).toBe("Create issue");
    const source = run([]);
    source.definitionSnapshot = {
      trigger: {
        availableTriggerId: "gmail",
        triggerMetadata: { event: "new_labeled_email" },
      },
    };
    expect(triggerInfo(source)).toMatchObject({
      key: "gmail",
      name: "Gmail",
      event: "New Labeled Email",
    });
    expect(triggerInfo(run([])).name).toBe("Trigger");
  });
});
