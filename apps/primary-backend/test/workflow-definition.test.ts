import { describe, expect, it } from "vitest";
import { HttpError } from "../src/errors";
import {
  createDefinitionSnapshot,
  validateConnectorConfiguration,
  workflowActivationReadiness,
} from "../src/workflow-definition";

describe("workflow definitions", () => {
  const configuredWorkflow = {
    name: "Configured workflow",
    description: null,
    trigger: { triggerId: "webhook", metadata: {} },
    actions: [
      {
        actionId: "email",
        metadata: { email: "{customer.email}", body: "Hello" },
        sortingOrder: 0,
      },
    ],
  };

  it("keeps disabled positions without publishing their configuration", () => {
    const disabled = {
      actionId: "email",
      editor: { disabled: true },
      metadata: { body: "private" },
      sortingOrder: 0,
    };
    const snapshot = createDefinitionSnapshot({
      ...configuredWorkflow,
      actions: [disabled],
    });
    expect(snapshot.actions[0]).toMatchObject({
      availableActionId: "flow-control",
      actionMetadata: { event: "disabled" },
    });
    expect(() =>
      createDefinitionSnapshot({
        ...configuredWorkflow,
        actions: [{ ...disabled, actionId: "flow-control" }],
      }),
    ).toThrow("cannot be disabled");
  });

  it("only allows fully configured workflows to be activated", () => {
    expect(workflowActivationReadiness(configuredWorkflow)).toEqual({
      ready: true,
      reason: null,
    });
    for (const workflow of [
      { ...configuredWorkflow, trigger: null },
      { ...configuredWorkflow, actions: [] },
      {
        ...configuredWorkflow,
        trigger: { triggerId: "schedule", metadata: { intervalSeconds: -1 } },
      },
      {
        ...configuredWorkflow,
        actions: [
          { actionId: "email", metadata: { email: "" }, sortingOrder: 0 },
        ],
      },
    ]) {
      expect(workflowActivationReadiness(workflow)).toMatchObject({
        ready: false,
        reason: expect.any(String),
      });
      expect(() => createDefinitionSnapshot(workflow)).toThrow();
    }
  });

  it("does not publish a trigger-test draft that has no configured actions", () => {
    expect(() =>
      createDefinitionSnapshot({
        name: "Trigger-only draft",
        description: null,
        trigger: { triggerId: "webhook", metadata: {} },
        actions: [],
      }),
    ).toThrow("Add and configure an action");
  });
  it("records Gemini provider and model in published snapshots", () => {
    const snapshot = createDefinitionSnapshot({
      name: "Gemini summary",
      description: null,
      trigger: { triggerId: "webhook", metadata: {} },
      actions: [
        {
          actionId: "ai",
          sortingOrder: 0,
          metadata: {
            provider: "gemini",
            instructions: "Summarise",
            input: "{payment.reason}",
          },
        },
      ],
    });
    expect(snapshot.actions[0]?.actionMetadata).toMatchObject({
      provider: "gemini",
      model: "gemini-3.1-flash-lite",
      maxOutputTokens: 512,
    });
  });
  it("rejects AI loops and workflows above the AI attempt allowance", () => {
    expect(() =>
      validateConnectorConfiguration([
        {
          availableActionId: "loop",
          actionMetadata: { action: { actionType: "ai" } },
        },
      ]),
    ).toThrow("Add AI as a separate workflow step");
    expect(() =>
      validateConnectorConfiguration(
        Array.from({ length: 6 }, () => ({
          availableActionId: "ai",
          actionMetadata: { instructions: "Summarise", input: "hello" },
        })),
      ),
    ).toThrow("at most 5 AI steps");
  });
  it("pins AI defaults into published snapshots", () => {
    const snapshot = createDefinitionSnapshot({
      name: "AI summary",
      description: null,
      trigger: { triggerId: "webhook", metadata: {} },
      actions: [
        {
          actionId: "ai",
          sortingOrder: 0,
          metadata: { instructions: "Summarise", input: "{payment.reason}" },
        },
      ],
    });
    expect(snapshot.actions[0]?.actionMetadata).toMatchObject({
      model: "gemini-3.1-flash-lite",
      maxOutputTokens: 512,
    });
  });
  it("accepts configured connectors and template values", () => {
    expect(() =>
      validateConnectorConfiguration([
        {
          availableActionId: "email",
          actionMetadata: {
            email: "{customer.email}",
            body: "Hello {customer.name}",
          },
        },
      ]),
    ).not.toThrow();
  });

  it("returns actionable connector validation details", () => {
    try {
      validateConnectorConfiguration([
        { availableActionId: "email", actionMetadata: { email: "" } },
      ]);
      throw new Error("Expected validation to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError);
      expect((error as HttpError).code).toBe("INVALID_CONNECTOR_CONFIGURATION");
      expect((error as HttpError).details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ actionIndex: 0, path: "email" }),
          expect.objectContaining({ actionIndex: 0, path: "body" }),
        ]),
      );
    }
  });

  it("creates an ordered immutable definition payload", () => {
    expect(
      createDefinitionSnapshot({
        name: "Payment confirmation",
        description: null,
        trigger: { triggerId: "webhook", metadata: {} },
        actions: [
          {
            actionId: "email",
            metadata: { email: "{customer.email}", body: "Paid" },
            sortingOrder: 0,
          },
        ],
      }),
    ).toMatchObject({
      name: "Payment confirmation",
      trigger: { availableTriggerId: "webhook" },
      actions: [{ availableActionId: "email", sortingOrder: 0 }],
    });
  });
});
