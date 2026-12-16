import { expect, it, vi } from "vitest";
import { flowPaths, skippedSteps } from "./flow";
import { hostActionRuntimeFor } from "../host-runtime";
import type { HostActionContext } from "../host-types";

const steps = (...events: string[]) =>
  events.map((name) => {
    const [event, match] = name.split(":");
    return {
      actionType: event === "send" ? "smtp" : "flow-control",
      input: { event, match },
    };
  });
const execute = (actionMetadata: Record<string, string>) =>
  hostActionRuntimeFor("flow-control", 1)!({
    actionMetadata,
    idempotencyKey: "flow-test",
    sendEmail: vi.fn(),
    connectionCredentials: vi.fn(),
    solanaWallet: vi.fn(),
    sendSol: vi.fn(),
    parse: (s: string) => s,
    runMetadata: { cost: 25 },
  } as HostActionContext);
it("routes both outcomes around nested blocks", () => {
  const plan = steps("if", "if", "send", "end", "else", "send", "end", "send");
  expect(skippedSteps(plan, 0, { matched: false })).toEqual([1, 2, 3]);
  expect(skippedSteps(plan, 0, { matched: true })).toEqual([4, 5]);
  expect(skippedSteps(plan, 1, { matched: false })).toEqual([2]);
});
it("selects one case or the default and rejoins", () => {
  const plan = steps(
    "switch",
    "case:A",
    "send",
    "case:B",
    "send",
    "else",
    "send",
    "end",
    "send",
  );
  expect(skippedSteps(plan, 0, { value: "B" })).toEqual([1, 2, 5, 6]);
  expect(skippedSteps(plan, 0, { value: "other" })).toEqual([1, 2, 3, 4]);
});
it("handles a false filter and rejects malformed paths", () => {
  expect(
    skippedSteps(steps("filter", "send", "send"), 0, { matched: false }),
  ).toEqual([1, 2]);
  for (const invalid of [
    ["if"],
    ["else"],
    ["end"],
    ["switch", "send", "end"],
    ["switch", "case:a", "case:a", "end"],
    ["if", "else", "else", "end"],
  ])
    expect(() => flowPaths(steps(...invalid))).toThrow();
});
it("evaluates mapped numbers and fails closed on missing fields", async () => {
  const condition = {
    event: "if",
    input: "{cost}",
    operator: "above",
    target: "10",
  };
  expect(await execute(condition)).toEqual({ matched: true });
  await expect(execute({ ...condition, input: "{missing}" })).rejects.toThrow();
});
it("computes durable wake times with a bounded duration", async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    expect(await execute({ event: "wait", amount: "2", unit: "days" })).toEqual(
      { resumeAt: "2026-01-03T00:00:00.000Z" },
    );
    await expect(
      execute({ event: "wait", amount: "366", unit: "days" }),
    ).rejects.toThrow();
  } finally {
    vi.useRealTimers();
  }
});

it("bounds each loop, prohibits unsupported nesting and validates retry settings", async () => {
  expect(await execute({ event: "each", items: "[1,2]" })).toMatchObject({
    count: 2,
  });
  await expect(
    execute({ event: "each", items: JSON.stringify(Array(51).fill(1)) }),
  ).rejects.toThrow();
  expect(() => flowPaths(steps("each", "if", "send", "end", "end"))).toThrow();
  expect(() => flowPaths(steps("each", "send", "send", "end"))).not.toThrow();
  await expect(execute({ event: "retry", attempts: "6" })).rejects.toThrow();
  expect(await execute({ event: "retry", attempts: "1" })).toEqual({
    attempts: 1,
  });
});

it("keeps disabled action positions inside loops and next to retry and error controls", () => {
  expect(() =>
    flowPaths(
      steps(
        "each",
        "disabled",
        "end",
        "retry",
        "disabled",
        "catch",
        "send",
        "end",
      ),
    ),
  ).not.toThrow();
});
