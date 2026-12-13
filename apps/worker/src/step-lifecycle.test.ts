import { afterEach, expect, it, vi } from "vitest";
import { createStepProcessor } from "./step-lifecycle";

afterEach(() => vi.useRealTimers());

function fixture(input: unknown = {}) {
  const step = { id: "step", actionType: "example", attemptCount: 1, input };
  const deps = {
    claim: vi.fn(async (): Promise<typeof step | null> => step),
    execute: vi.fn(async (_step: typeof step, _signal: AbortSignal) => ({
      ok: true,
    })),
    renew: vi.fn(async () => {}),
    complete: vi.fn(async () => {}),
    fail: vi.fn(async () => {}),
    logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
    leaseMs: 6000,
    timeoutMs: 5000,
  };
  const processEvent = createStepProcessor(deps);
  return { ...deps, step, run: () => processEvent("run", 0) };
}

it("does not run unclaimed steps", async () => {
  const f = fixture();
  f.claim.mockResolvedValue(null);
  await f.run();
  expect(f.execute).not.toHaveBeenCalled();
  expect(f.complete).not.toHaveBeenCalled();
});

it("aborts timed-out work and stops renewing its lease", async () => {
  vi.useFakeTimers();
  const f = fixture();
  f.execute.mockImplementation(() => new Promise(() => {}));
  const result = f.run();
  await vi.advanceTimersByTimeAsync(5000);
  await result;
  expect(f.execute.mock.calls[0]?.[1].aborted).toBe(true);
  expect(f.fail).toHaveBeenCalledWith(f.step, new Error("ACTION_TIMEOUT"));
  expect(f.renew).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});

it("continues only when an action fails and the policy allows it", async () => {
  const f = fixture({ onError: "continue" });
  f.execute.mockRejectedValue(new Error("No rows"));
  await f.run();
  expect(f.complete).toHaveBeenCalledWith(f.step, {
    error: "No rows",
    continued: true,
  });
  expect(f.fail).not.toHaveBeenCalled();
});

it("never retries a failed commit as a successful continued action", async () => {
  const f = fixture({ onError: "continue" });
  f.complete.mockRejectedValue(new Error("Lease lost"));
  await expect(f.run()).rejects.toThrow("Lease lost");
  expect(f.complete).toHaveBeenCalledTimes(1);
  expect(f.fail).not.toHaveBeenCalled();
});
