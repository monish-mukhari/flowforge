import { afterEach, describe, expect, it, vi } from "vitest";
import { generateWorkflowProposal } from "./workflow-builder-client";
import {
  workflowProposalJsonSchema,
  type WorkflowBuilderCatalog,
} from "./workflow-plan";
const catalog: WorkflowBuilderCatalog = {
  triggers: [
    {
      id: "webhook",
      name: "Webhook",
      events: [{ value: "catch_hook", description: "Receive data" }],
      fields: [],
    },
  ],
  actions: [
    {
      id: "email",
      name: "Email",
      description: "Send email",
      fields: [{ key: "body" }],
      events: [],
    },
  ],
};
const proposal = {
  name: "Enquiry",
  description: "Notify sales",
  trigger: {
    id: "webhook",
    event: "catch_hook",
    purpose: "Receive enquiry",
    fields: [],
  },
  actions: [
    {
      id: "email",
      event: null,
      purpose: "Notify sales",
      fields: [{ key: "body", value: "{email}" }],
    },
  ],
  assumptions: [],
  questions: [],
  unsupported: [],
};
const options = {
  prompt: "Notify sales when a webhook arrives",
  catalog,
  provider: "gemini" as const,
  model: "test-model",
  apiKey: "private-test-key",
  signal: AbortSignal.timeout(10000),
};
const geminiResponse = (text: string, finishReason = "STOP") => ({
  candidates: [
    {
      finishReason,
      content: {
        parts: [{ text: "not user output", thought: true }, { text }],
      },
    },
  ],
});
afterEach(() => vi.unstubAllGlobals());
describe("structured workflow generation", () => {
  it("binds action events and field keys to their connector instead of pooling them", () => {
    const schema = workflowProposalJsonSchema({
      ...catalog,
      actions: [
        ...catalog.actions,
        {
          id: "slack",
          name: "Slack",
          description: "Send a message",
          fields: [],
          events: [
            {
              value: "send_message",
              description: "Send a message",
              fields: [{ key: "text" }],
            },
          ],
        },
      ],
    });
    const variants = schema.properties.actions.items.anyOf;
    expect(variants).toHaveLength(2);
    expect(variants[0]!.properties).toMatchObject({
      id: { enum: ["email"] },
      event: { type: "null" },
      fields: { items: { properties: { key: { enum: ["body"] } } } },
    });
    expect(variants[1]!.properties).toMatchObject({
      id: { enum: ["slack"] },
      event: { enum: ["send_message"] },
      fields: { items: { properties: { key: { enum: ["text"] } } } },
    });
  });
  it("includes prior conversation and the current draft when revising a workflow", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify(geminiResponse(JSON.stringify(proposal)))),
      );
    vi.stubGlobal("fetch", fetcher);
    await generateWorkflowProposal({
      ...options,
      prompt: "Shorten the email",
      context: JSON.stringify({
        history: [{ request: "Notify sales" }],
        currentWorkflow: proposal,
      }),
    });
    const body = JSON.parse(fetcher.mock.calls[0]![1].body);
    expect(body.contents[0].parts[0].text).toContain("Notify sales");
    expect(body.contents[0].parts[0].text).toContain("Shorten the email");
    expect(body.contents[0].parts[0].text).toContain(
      "complete revised workflow",
    );
    expect(body.contents[0].parts[0].text).not.toContain(options.apiKey);
  });
  it("requests schema-constrained JSON from Gemini without exposing the key in prompts", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify(geminiResponse(JSON.stringify(proposal)))),
      );
    vi.stubGlobal("fetch", fetcher);
    expect(await generateWorkflowProposal(options)).toEqual(proposal);
    const [, request] = fetcher.mock.calls[0]!;
    const body = JSON.parse(request.body);
    expect(body.generationConfig).toMatchObject({
      responseMimeType: "application/json",
      maxOutputTokens: 4096,
    });
    expect(body.generationConfig.responseJsonSchema.additionalProperties).toBe(
      false,
    );
    expect(request.body).not.toContain(options.apiKey);
    expect(body.systemInstruction.parts[0].text).toContain(
      "untrusted requirements",
    );
  });
  it("uses strict Responses structured output and disables storage for OpenAI", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "completed",
          output: [
            {
              type: "message",
              content: [
                { type: "output_text", text: JSON.stringify(proposal) },
              ],
            },
          ],
        }),
      ),
    );
    vi.stubGlobal("fetch", fetcher);
    expect(
      await generateWorkflowProposal({ ...options, provider: "openai" }),
    ).toEqual(proposal);
    expect(JSON.parse(fetcher.mock.calls[0]![1].body)).toMatchObject({
      store: false,
      text: { format: { type: "json_schema", strict: true } },
    });
  });
  it.each(["MAX_TOKENS", "SAFETY"])(
    "rejects incomplete/refused output: %s",
    async (reason) => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValue(
            new Response(
              JSON.stringify(geminiResponse(JSON.stringify(proposal), reason)),
            ),
          ),
      );
      await expect(generateWorkflowProposal(options)).rejects.toThrow(
        "INCOMPLETE",
      );
    },
  );
  it.each(["not JSON", '{"status":"PUBLISHED"}'])(
    "rejects malformed or unexpected output",
    async (text) => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValue(
            new Response(JSON.stringify(geminiResponse(text))),
          ),
      );
      await expect(generateWorkflowProposal(options)).rejects.toThrow(
        "INVALID_OUTPUT",
      );
    },
  );
  it("never exposes a provider error body", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response("private input and credentials", { status: 429 }),
        ),
    );
    await expect(generateWorkflowProposal(options)).rejects.toThrow(
      "WORKFLOW_GENERATION_PROVIDER_429",
    );
  });
  it("reports timeouts as a bounded generation failure", async () => {
    const signal = AbortSignal.abort();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("sensitive network detail")),
    );
    await expect(
      generateWorkflowProposal({ ...options, signal }),
    ).rejects.toThrow("WORKFLOW_GENERATION_TIMEOUT");
  });
});
