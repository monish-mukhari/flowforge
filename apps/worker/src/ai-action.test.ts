import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executeConnectorAction } from "./connector-executors";
import { parse } from "./parser";

beforeEach(() => vi.stubEnv("JONA_MANAGED_PROVIDERS", "openai"));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const action = {
  actionType: "ai",
  connectorVersion: 1,
  userId: 1,
  idempotencyKey: "run:0",
  actionMetadata: {
    provider: "openai",
    instructions: "Summarise the failure.",
    input: "Customer: {customer.name}. Reason: {payment.reason}",
  },
  runMetadata: {
    customer: { name: "Ada" },
    payment: { reason: "expired card" },
    secret: "not-selected",
  },
};

describe("AI connector workflow integration", () => {
  it("renders only selected input and exposes text to downstream templates", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test");
    vi.stubEnv("JONA_MANAGED_PROVIDERS", "openai");
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: "resp_1",
          model: "gpt-4.1-mini-2025-04-14",
          status: "completed",
          usage: { input_tokens: 20, output_tokens: 6, total_tokens: 26 },
          output: [
            {
              type: "message",
              content: [{ type: "output_text", text: "Ada's card expired." }],
            },
          ],
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const output = await executeConnectorAction(action);
    const body = JSON.parse(fetchMock.mock.calls[0]![1].body);
    expect(body.input).toBe("Customer: Ada. Reason: expired card");
    expect(JSON.stringify(body)).not.toContain("not-selected");
    expect(parse("Summary: {last.text}", { last: output })).toBe(
      "Summary: Ada's card expired.",
    );
    expect(parse("{steps.0.text}", { steps: { 0: output } })).toBe(
      "Ada's card expired.",
    );
  });

  it("rejects oversized rendered values before a paid request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      executeConnectorAction({
        ...action,
        runMetadata: {
          customer: { name: "x".repeat(12001) },
          payment: { reason: "expired" },
        },
      }),
    ).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not send a request if a mapped field is missing", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      executeConnectorAction({ ...action, runMetadata: {} }),
    ).rejects.toThrow("Template value not found");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
