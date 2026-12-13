import { expect, it } from "vitest";
import { actionReviews } from "./reviews";

it("exposes only passing outputs matching the current trigger and upstream steps", () => {
  const draft = {
    actions: [
      {
        key: 11,
        app: { id: "github", name: "GitHub", image: "" },
        metadata: { number: "42" },
      },
    ],
    trigger: { id: "webhook", name: "Webhook", image: "" },
    triggerMetadata: {},
    sampleText: '{"id":1}',
    triggerComplete: true,
    solanaWallet: null,
    wizardRecords: {},
  };
  const reviewed = actionReviews(draft).configureSignature(0);
  const record = {
    reviewed,
    outcome: "passed" as const,
    output: { title: "example" },
  };
  const current = { ...draft, wizardRecords: { "action:11": record } };
  expect(actionReviews(current).mappingSources(1)[1]?.output).toEqual(
    record.output,
  );
  expect(
    actionReviews({ ...current, sampleText: "{}" }).previousOutputs(1),
  ).toEqual({});
  expect(
    actionReviews({
      ...current,
      actions: [{ ...draft.actions[0]!, metadata: { number: "43" } }],
    }).previousOutputs(1),
  ).toEqual({});
  expect(
    actionReviews({
      ...current,
      wizardRecords: { "action:11": { ...record, outcome: "skipped" } },
    }).previousOutputs(1),
  ).toEqual({});
});
