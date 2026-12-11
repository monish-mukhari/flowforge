import { afterEach, describe, expect, it, vi } from "vitest";
const provider = vi.hoisted(() => ({ generate: vi.fn() }));
vi.mock("@repo/ai/workflow-builder-client", () => ({
  generateWorkflowProposal: provider.generate,
}));
import { AIActionError } from "@repo/ai/client";
import {
  workflowBuilderCatalog,
  validateWorkflowProposal,
  planStepMetadata,
  generateWorkflowPlan,
} from "../src/workflow-builder";
import type { WorkflowProposal } from "@repo/ai/workflow-plan";
const catalog = workflowBuilderCatalog(
  ["webhook", "gmail", "schedule"],
  ["ai", "slack", "email", "http"],
);
function proposal(): WorkflowProposal {
  return {
    name: "Lead summary",
    description: "Summarize and notify sales",
    trigger: {
      id: "webhook",
      event: "catch_hook",
      purpose: "Receive a lead",
      fields: [],
    },
    actions: [
      {
        id: "ai",
        event: null,
        purpose: "Summarize the enquiry",
        fields: [
          { key: "instructions", value: "Summarize the enquiry" },
          { key: "input", value: "{customer.message}" },
        ],
      },
      {
        id: "slack",
        event: "send_message",
        purpose: "Notify sales",
        fields: [{ key: "text", value: "{steps.0.text}" }],
      },
    ],
    assumptions: ["The webhook provides customer.message."],
    questions: [],
    unsupported: [],
  };
}
describe("workflow generation correction", () => {
  afterEach(() => vi.resetAllMocks());
  const options = {
    prompt: "Summarize webhook leads and notify Slack",
    provider: "gemini" as const,
    model: "test-model",
    apiKey: "test-key",
    catalog,
    signal: AbortSignal.timeout(60000),
  };
  it("repairs a first-action self-reference using the same deadline", async () => {
    const invalid = proposal();
    invalid.actions[0]!.fields[1]!.value = "{steps.0.message}";
    provider.generate
      .mockResolvedValueOnce(invalid)
      .mockResolvedValueOnce(proposal());
    const result = await generateWorkflowPlan(options);
    expect(result.canCreate).toBe(true);
    expect(provider.generate).toHaveBeenCalledTimes(2);
    expect(provider.generate.mock.calls[1]![0]).toMatchObject({
      signal: options.signal,
      validationFeedback: expect.stringContaining(
        "first action cannot reference steps",
      ),
    });
  });
  it("rejects a persistently invalid mapping after one correction attempt", async () => {
    const invalid = proposal();
    invalid.actions[0]!.fields[1]!.value = "{steps.0.message}";
    provider.generate.mockResolvedValue(invalid);
    await expect(generateWorkflowPlan(options)).rejects.toMatchObject({
      code: "WORKFLOW_GENERATION_INVALID_PLAN",
      details: { reason: "mapping" },
    });
    expect(provider.generate).toHaveBeenCalledTimes(2);
  });
  it("repairs malformed structured output", async () => {
    provider.generate
      .mockRejectedValueOnce(
        new AIActionError("WORKFLOW_GENERATION_INVALID_OUTPUT"),
      )
      .mockResolvedValueOnce(proposal());
    expect((await generateWorkflowPlan(options)).canCreate).toBe(true);
    expect(provider.generate).toHaveBeenCalledTimes(2);
  });
  it("does not retry provider limits", async () => {
    provider.generate.mockRejectedValue(
      new AIActionError("WORKFLOW_GENERATION_PROVIDER_429"),
    );
    await expect(generateWorkflowPlan(options)).rejects.toThrow("PROVIDER_429");
    expect(provider.generate).toHaveBeenCalledTimes(1);
  });
  it("does not retry past the shared deadline", async () => {
    provider.generate.mockRejectedValue(
      new AIActionError("WORKFLOW_GENERATION_INVALID_OUTPUT"),
    );
    await expect(
      generateWorkflowPlan({ ...options, signal: AbortSignal.abort() }),
    ).rejects.toThrow("INVALID_OUTPUT");
    expect(provider.generate).toHaveBeenCalledTimes(1);
  });
});
describe("workflow proposal validation", () => {
  it("clears invented resource IDs and recipients so they must be selected by the user", () => {
    const input = proposal();
    input.actions[1]!.fields.push({ key: "channel", value: "CHANNEL_ID" });
    const plan = validateWorkflowProposal(
      input,
      catalog,
      "Summarize leads and notify sales in Slack",
    );
    expect(
      plan.actions[1]!.fields.some((field) => field.key === "channel"),
    ).toBe(false);
    const notification = proposal();
    notification.actions = [
      {
        id: "email",
        event: null,
        purpose: "Notify",
        fields: [
          { key: "email", value: "invented@example.com" },
          { key: "body", value: "New enquiry" },
        ],
      },
    ];
    expect(
      validateWorkflowProposal(notification, catalog, "Email our sales team")
        .actions[0]!.fields,
    ).toEqual([{ key: "body", value: "New enquiry" }]);
    expect(
      validateWorkflowProposal(
        notification,
        catalog,
        "Email invented@example.com",
      ).actions[0]!.fields,
    ).toHaveLength(2);
  });
  it("does not retain a model-invented endpoint even when it contains a data mapping", () => {
    const input = proposal();
    input.actions = [
      {
        id: "http",
        event: null,
        purpose: "Send enquiry",
        fields: [
          { key: "method", value: "POST" },
          { key: "url", value: "https://not-requested.example/{email}" },
        ],
      },
    ];
    expect(
      validateWorkflowProposal(
        input,
        catalog,
        "Send a lead to our reporting API",
      ).actions[0]!.fields,
    ).toEqual([{ key: "method", value: "POST" }]);
  });
  it("accepts supported steps and backward mappings while requiring account review", () => {
    const plan = validateWorkflowProposal(proposal(), catalog);
    expect(plan.canCreate).toBe(true);
    expect(plan.requirements.join(" ")).toContain("Slack account");
    expect(planStepMetadata(plan.actions[1]!)).toEqual({
      event: "send_message",
      text: "{steps.0.text}",
    });
  });
  it("only exposes available connectors and their actual supported events", () => {
    expect(catalog.actions.some((item) => item.id === "solana")).toBe(false);
    expect(
      catalog.triggers
        .find((item) => item.id === "webhook")!
        .events.some((item) => item.value === "retrieve_poll"),
    ).toBe(false);
    expect(JSON.stringify(catalog)).not.toContain('"connectionId"');
  });
  it.each(["invented-app", "loop", "branch"])(
    "rejects unsupported connector %s",
    (id) => {
      const input = proposal();
      input.actions[0]!.id = id;
      expect(() => validateWorkflowProposal(input, catalog)).toThrow(
        "valid draft",
      );
    },
  );
  it("rejects invented events and unknown configuration fields", () => {
    const input = proposal();
    input.actions[1]!.event = "send_sms";
    expect(() => validateWorkflowProposal(input, catalog)).toThrow();
    input.actions[1]!.event = "send_message";
    input.actions[1]!.fields.push({ key: "madeUpField", value: "yes" });
    expect(() => validateWorkflowProposal(input, catalog)).toThrow();
  });
  it.each(["connectionId", "apiKey", "__proto__", "credentials"])(
    "rejects generated private field %s",
    (key) => {
      const input = proposal();
      input.actions[0]!.fields.push({ key, value: "private-account" });
      expect(() => validateWorkflowProposal(input, catalog)).toThrow();
    },
  );
  it.each(["{steps.1.text}", "{steps.2.text}", "{steps.-1.text}"])(
    "rejects current, forward, and invalid references %s",
    (value) => {
      const input = proposal();
      input.actions[1]!.fields[0]!.value = value;
      expect(() => validateWorkflowProposal(input, catalog)).toThrow();
    },
  );
  it("rejects last in the first action and duplicate keys", () => {
    const input = proposal();
    input.actions[0]!.fields[1]!.value = "{last.text}";
    expect(() => validateWorkflowProposal(input, catalog)).toThrow();
    input.actions[0]!.fields[1]!.value = "{email}";
    input.actions[0]!.fields.push({ key: "input", value: "override" });
    expect(() => validateWorkflowProposal(input, catalog)).toThrow();
  });
  it.each(["{last}", "{steps.0}", "{steps.0.__proto__.text}"])(
    "rejects non-scalar or reserved mappings %s",
    (value) => {
      const input = proposal();
      input.actions[1]!.fields[0]!.value = value;
      expect(() => validateWorkflowProposal(input, catalog)).toThrow();
    },
  );
  it.each([
    [{ key: "url", value: "http://localhost/private" }],
    [{ key: "url", value: "https://user:secret@example.com" }],
    [{ key: "url", value: "https://example.com?apiKey=secret" }],
    [{ key: "headers", value: '{"Authorization":"Bearer private"}' }],
  ])("rejects unsafe generated URL or headers", (fields) => {
    const input = proposal();
    input.actions = [{ id: "http", event: null, purpose: "Call API", fields }];
    expect(() => validateWorkflowProposal(input, catalog)).toThrow();
  });
  it("does not let ambiguous or unsupported requests become drafts", () => {
    const input = proposal();
    input.trigger = null;
    input.actions = [];
    input.questions = ["What event starts this process?"];
    expect(validateWorkflowProposal(input, catalog).canCreate).toBe(false);
    const unsupported = proposal();
    unsupported.unsupported = ["Salesforce is not in the supported catalog."];
    expect(validateWorkflowProposal(unsupported, catalog).canCreate).toBe(
      false,
    );
  });
});
