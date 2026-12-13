import { expect, it, vi } from "vitest";
import { dispatchAction, type ActionInput } from "./dispatch-action";

const input = {
  actionType: "example",
  connectorVersion: 2,
  userId: 7,
  idempotencyKey: "run:2",
  actionMetadata: {},
  runMetadata: { name: "Ada" },
  signal: new AbortController().signal,
};

it("passes published version, actor, cancellation and retry identity to the adapter", async () => {
  const execute = vi.fn(async (_: ActionInput) => ({ id: "42" }));
  expect(await dispatchAction({ ...input, isTest: false }, execute)).toEqual({
    id: "42",
  });
  expect(execute).toHaveBeenCalledWith(input);
});

it("keeps loop item order and stable keys without requiring Kafka or a database", async () => {
  const execute = vi.fn(async (action: ActionInput) => ({
    item: action.runMetadata.item,
  }));
  const step = {
    ...input,
    isTest: false,
    actionType: "loop",
    actionMetadata: { items: '["a","b"]', action: { actionType: "email" } },
  };
  expect(await dispatchAction(step, execute)).toEqual({
    count: 2,
    results: [{ item: "a" }, { item: "b" }],
  });
  expect(execute.mock.calls.map(([action]) => action.idempotencyKey)).toEqual([
    "run:2:0",
    "run:2:1",
  ]);
});

it("does not dispatch built-in filters to external adapters", async () => {
  const execute = vi.fn();
  expect(
    await dispatchAction(
      {
        ...input,
        isTest: false,
        actionType: "filter",
        actionMetadata: { input: "{name}", value: "Ada" },
      },
      execute,
    ),
  ).toEqual({ matched: true, branch: "true" });
  expect(execute).not.toHaveBeenCalled();
});
