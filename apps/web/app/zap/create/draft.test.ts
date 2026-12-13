import { expect, it } from "vitest";
import { actionDescription, buildPayload, validateDraft } from "./draft";

const trigger = { id: "webhook", name: "Webhook", image: "" };
const app = { id: "github", name: "GitHub", image: "" };
const metadata = {
  event: "get_issue",
  connectionId: "00000000-0000-4000-8000-000000000001",
  repository: "team/app",
  number: "42",
};

it("persists stable app keys and fields without local editor state", () => {
  const actions = [{ key: 123, app, metadata }];
  expect(validateDraft("Issue", trigger, {}, actions)).toEqual([]);
  expect(buildPayload(" Issue ", trigger, {}, actions)).toEqual({
    name: "Issue",
    availableTriggerId: "webhook",
    triggerMetadata: {},
    actions: [{ availableActionId: "github", actionMetadata: metadata }],
  });
  expect(actionDescription(app.id, metadata)).toContain("GitHub issue");
});

it("rejects empty action slots before they become a saved payload", () => {
  const actions = [
    { key: 1, metadata: {} },
    { key: 2, metadata: {} },
  ];
  expect(validateDraft("Issue", trigger, {}, actions)).toEqual([
    "Choose an app for every action.",
  ]);
  expect(() => buildPayload("Issue", trigger, {}, actions)).toThrow(
    "Choose an app",
  );
});
