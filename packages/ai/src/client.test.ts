import { afterEach, describe, expect, it, vi } from "vitest";
import { generateText } from "./client";
import { AI_MODEL, aiActionSchema } from "./contract";

const configuration = {
  provider: "openai",
  instructions: "Summarise the failure.",
  input: "Card expired.",
};
function providerResponse(overrides = {}) {
  return {
    id: "resp_test",
    model: AI_MODEL,
    status: "completed",
    usage: { input_tokens: 20, output_tokens: 5, total_tokens: 25 },
    output: [
      {
        type: "message",
        content: [{ type: "output_text", text: "The card expired." }],
      },
    ],
    ...overrides,
  };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("AI Text action", () => {
  it("returns usable text and usage without exposing credentials", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(providerResponse()), {
        headers: { "x-request-id": "req_test" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const output = await generateText({ configuration, apiKey: "test-secret" });
    expect(output).toMatchObject({
      text: "The card expired.",
      requestId: "req_test",
      usage: { totalTokens: 25 },
    });
    const [url, options] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(JSON.parse(options.body)).toMatchObject({
      model: AI_MODEL,
      input: configuration.input,
      max_output_tokens: 512,
      store: false,
    });
    expect(JSON.stringify(output)).not.toContain("test-secret");
  });

  it("fails before making a request when credentials are missing", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      generateText({ configuration, apiKey: "" }),
    ).rejects.toMatchObject({
      retryable: false,
      message: expect.stringContaining("AI_NOT_CONFIGURED"),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([401, 403, 429, 500])(
    "classifies HTTP %s without leaking provider errors",
    async (status) => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValue(new Response("secret echoed payload", { status })),
      );
      await expect(
        generateText({ configuration, apiKey: "test" }),
      ).rejects.toMatchObject({
        message: `AI_PROVIDER_HTTP_${status}`,
        retryable: status === 429 || status >= 500,
      });
    },
  );

  it.each([
    [
      "incomplete",
      providerResponse({ status: "incomplete" }),
      "AI_INCOMPLETE_RESPONSE",
    ],
    [
      "refusal",
      providerResponse({
        output: [{ type: "message", content: [{ type: "refusal" }] }],
      }),
      "AI_REFUSED",
    ],
    ["empty", providerResponse({ output: [] }), "AI_EMPTY_OR_OVERSIZED_OUTPUT"],
    ["malformed", { unexpected: true }, "AI_INVALID_RESPONSE"],
  ])(
    "does not pass %s output to downstream steps",
    async (_name, body, message) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(new Response(JSON.stringify(body))),
      );
      await expect(
        generateText({ configuration, apiKey: "test" }),
      ).rejects.toMatchObject({ message, retryable: false });
    },
  );

  it("retains reported usage on incomplete generations", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify(providerResponse({ status: "incomplete" })),
          ),
        ),
    );
    await expect(
      generateText({ configuration, apiKey: "test" }),
    ).rejects.toMatchObject({ details: { usage: { totalTokens: 25 } } });
  });

  it("passes cancellation to the provider request", async () => {
    const controller = new AbortController();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url, options) =>
          new Promise((_resolve, reject) => {
            options.signal.addEventListener(
              "abort",
              () => reject(new Error("aborted")),
              { once: true },
            );
          }),
      ),
    );
    const request = generateText({
      configuration,
      apiKey: "test",
      signal: controller.signal,
    });
    controller.abort();
    await expect(request).rejects.toMatchObject({
      message: "AI_REQUEST_CANCELLED",
    });
  });

  it("bounds rendered input, instructions, models, and output tokens", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    for (const invalid of [
      { input: "x".repeat(12001) },
      { instructions: "x".repeat(4001) },
      { model: "unapproved-model" },
      { maxOutputTokens: 10000 },
    ]) {
      await expect(
        generateText({
          configuration: { ...configuration, ...invalid },
          apiKey: "test",
        }),
      ).rejects.toThrow();
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(aiActionSchema.parse(configuration)).toMatchObject({
      model: AI_MODEL,
      maxOutputTokens: 512,
    });
  });
});
