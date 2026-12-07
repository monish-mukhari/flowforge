import { describe, expect, it } from "vitest";
import { parseWorkflowImport } from "./workflow-import";

const exported = {
  version: 1,
  workflow: {
    name: "Payment confirmation",
    description: null,
    trigger: { id: "webhook", metadata: { event: "catch_hook" } },
    actions: [
      { id: "email", metadata: { email: "{customer.email}", body: "Paid" } },
    ],
  },
};
describe("workflow import files", () => {
  it("preserves exported configuration and template values", () => {
    expect(parseWorkflowImport(JSON.stringify(exported))).toEqual(exported);
  });
  it("defaults missing metadata and rejects unknown file versions", () => {
    expect(
      parseWorkflowImport(
        JSON.stringify({
          workflow: {
            name: " Draft ",
            trigger: { id: "webhook" },
            actions: [{ id: "email" }],
          },
        }),
      ),
    ).toMatchObject({
      version: 1,
      workflow: {
        name: "Draft",
        trigger: { metadata: {} },
        actions: [{ metadata: {} }],
      },
    });
    expect(() =>
      parseWorkflowImport(JSON.stringify({ ...exported, version: 2 })),
    ).toThrow("version is not supported");
  });
  it("rejects malformed JSON, unrelated JSON and invalid trigger/action structures", () => {
    for (const text of [
      "",
      "{invalid",
      "null",
      "[]",
      "{}",
      JSON.stringify({ workflow: {} }),
      JSON.stringify({
        ...exported,
        workflow: { ...exported.workflow, trigger: null },
      }),
      JSON.stringify({
        ...exported,
        workflow: {
          ...exported.workflow,
          actions: [{ id: "email", metadata: [] }],
        },
      }),
    ]) {
      expect(() => parseWorkflowImport(text)).toThrow();
    }
  });
  it("enforces name, description and action limits before creating a workflow", () => {
    for (const patch of [
      { name: " " },
      { name: "a".repeat(121) },
      { description: "a".repeat(1001) },
      { actions: [] },
      {
        actions: Array.from({ length: 26 }, () => exported.workflow.actions[0]),
      },
    ]) {
      expect(() =>
        parseWorkflowImport(
          JSON.stringify({
            ...exported,
            workflow: { ...exported.workflow, ...patch },
          }),
        ),
      ).toThrow();
    }
  });
});
