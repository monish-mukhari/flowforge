import { expect, it } from "vitest";
import { queuedSteps } from "./queued-steps";

it("preserves published versions and step keys while supporting legacy actions", () => {
  const actions = [
    { availableActionId: "legacy", sortingOrder: 0 },
    {
      availableActionId: "modern",
      sortingOrder: 1,
      connectorVersion: 3,
      actionMetadata: { text: "hello" },
    },
  ];
  const result = queuedSteps(actions, "event:42");
  expect(result).toEqual({
    status: "QUEUED",
    steps: {
      create: [
        {
          actionType: "legacy",
          sortingOrder: 0,
          connectorVersion: 1,
          input: {},
          idempotencyKey: "event:42:0",
        },
        {
          actionType: "modern",
          sortingOrder: 1,
          connectorVersion: 3,
          input: { text: "hello" },
          idempotencyKey: "event:42:1",
        },
      ],
    },
    zapRunOutbox: { create: { stage: 0 } },
  });
  expect(queuedSteps(actions, "event:42")).toEqual(result);
  expect(queuedSteps(actions, "other")).not.toEqual(result);
});
