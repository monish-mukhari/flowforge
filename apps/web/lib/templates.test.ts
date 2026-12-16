import { describe, expect, it } from "vitest";
import { builderMetadata } from "./templates";

describe("template configuration in the builder", () => {
  it("preserves nested settings and template mappings instead of stringifying objects as [object Object]", () => {
    const metadata = builderMetadata({
      event: "send_email",
      subject: "Hi {customer.name}",
      nested: { fields: ["a", "b"] },
      enabled: false,
      limit: 10,
    });
    expect(metadata.subject).toBe("Hi {customer.name}");
    expect(JSON.parse(metadata.nested!)).toEqual({ fields: ["a", "b"] });
    expect(metadata.enabled).toBe("false");
    expect(metadata.limit).toBe("10");
  });
});

import { starterTemplates } from "./templates";
import { flowPaths } from "@repo/connectors/catalog";
import { restoreTemplate, changedSteps } from "./version-history";
it("checks starter paths and restores ordered draft fields without altering versions", () => {
  for (const template of starterTemplates)
    expect(() =>
      flowPaths(
        template.actions.map((a) => ({ actionType: a.id, input: a.metadata })),
      ),
    ).not.toThrow();
  const before = {
    id: "example",
    version: 1,
    publishedAt: "2026-01-01",
    definition: {
      name: "Test",
      trigger: { availableTriggerId: "webhook", triggerMetadata: {} },
      actions: [
        {
          availableActionId: "email",
          connectorVersion: 1,
          sortingOrder: 0,
          actionMetadata: { body: "Hello" },
        },
      ],
    },
  };
  const after = {
    ...before,
    definition: { ...before.definition, actions: [] },
  };
  expect(changedSteps(after, before)).toEqual(["Action 1 removed (email)"]);
  expect(restoreTemplate(before).actions[0]?.metadata.body).toBe("Hello");
});
