import { afterEach, describe, expect, it, vi } from "vitest";
import { generateText } from "./client";
import { AI_MODEL, GEMINI_MODEL, aiActionSchema } from "./contract";

const configuration = {
  provider: "gemini",
  instructions: "Summarise.",
  input: "Card expired.",
};
function reply(overrides = {}) {
  return {
    responseId: "gemini_response",
    modelVersion: GEMINI_MODEL,
    usageMetadata: {
      promptTokenCount: 20,
      candidatesTokenCount: 5,
      thoughtsTokenCount: 3,
      totalTokenCount: 28,
    },
    candidates: [
      {
        finishReason: "STOP",
        content: {
          parts: [
            { text: "internal thought", thought: true },
            { text: "The card expired." },
          ],
        },
      },
    ],
    ...overrides,
  };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Gemini AI provider", () => {
  it("uses Gemini credentials in a header and excludes internal thoughts", async () => {
    vi.stubEnv("GEMINI_API_KEY", "gemini-secret");
    vi.stubEnv("OPENAI_API_KEY", "openai-secret");
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify(reply())));
    vi.stubGlobal("fetch", fetchMock);
    const output = await generateText({ configuration });
    expect(output).toMatchObject({
      provider: "gemini",
      model: GEMINI_MODEL,
      text: "The card expired.",
      usage: { inputTokens: 20, outputTokens: 8, totalTokens: 28 },
    });
    const [url, options] = fetchMock.mock.calls[0]!;
    expect(url).toBe(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    );
    expect(options.headers["x-goog-api-key"]).toBe("gemini-secret");
    expect(JSON.stringify(options)).not.toContain("openai-secret");
    expect(JSON.parse(options.body)).toMatchObject({
      contents: [{ role: "user", parts: [{ text: "Card expired." }] }],
      generationConfig: { maxOutputTokens: 512, candidateCount: 1 },
    });
    expect(JSON.stringify(output)).not.toContain("secret");
    expect(JSON.stringify(output)).not.toContain("internal thought");
  });

  it("does not fall back to OpenAI credentials", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("OPENAI_API_KEY", "openai-secret");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(generateText({ configuration })).rejects.toThrow(
      "Set GEMINI_API_KEY",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [
      reply({ promptFeedback: { blockReason: "SAFETY" }, candidates: [] }),
      "AI_REFUSED",
    ],
    [reply({ candidates: [{ finishReason: "SAFETY" }] }), "AI_REFUSED"],
    [
      reply({
        candidates: [
          {
            finishReason: "MAX_TOKENS",
            content: { parts: [{ text: "partial" }] },
          },
        ],
      }),
      "AI_INCOMPLETE_RESPONSE",
    ],
    [
      reply({ candidates: [{ finishReason: "STOP", content: { parts: [] } }] }),
      "AI_EMPTY_OR_OVERSIZED_OUTPUT",
    ],
    [reply({ usageMetadata: undefined }), "AI_INVALID_RESPONSE"],
    [{ broken: true }, "AI_INCOMPLETE_RESPONSE"],
  ])(
    "rejects unsafe, incomplete, empty, and malformed results",
    async (body, message) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(new Response(JSON.stringify(body))),
      );
      await expect(
        generateText({ configuration, apiKey: "test" }),
      ).rejects.toMatchObject({ message, retryable: false });
    },
  );

  it.each([400, 403, 429, 503])(
    "classifies Gemini HTTP %s without persisting its body",
    async (status) => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValue(new Response("secret provider error", { status })),
      );
      await expect(
        generateText({ configuration, apiKey: "test" }),
      ).rejects.toMatchObject({
        message: `AI_PROVIDER_HTTP_${status}`,
        retryable: status === 429 || status >= 500,
        details: { provider: "gemini" },
      });
    },
  );

  it("aborts an in-flight Gemini request", async () => {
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
    const pending = generateText({
      configuration,
      apiKey: "test",
      signal: controller.signal,
    });
    controller.abort();
    await expect(pending).rejects.toThrow("AI_REQUEST_CANCELLED");
  });

  it("defaults to managed Gemini, preserves explicit OpenAI and rejects provider/model mismatches", () => {
    expect(
      aiActionSchema.parse({ instructions: "Summarise", input: "hello" }),
    ).toMatchObject({ provider: "gemini", model: GEMINI_MODEL });
    expect(
      aiActionSchema.parse({
        provider: "openai",
        model: AI_MODEL,
        instructions: "Summarise",
        input: "hello",
      }),
    ).toMatchObject({ provider: "openai", model: AI_MODEL });
    expect(aiActionSchema.parse(configuration)).toMatchObject({
      provider: "gemini",
      model: GEMINI_MODEL,
    });
    expect(
      aiActionSchema.safeParse({ ...configuration, model: AI_MODEL }).success,
    ).toBe(false);
    expect(
      aiActionSchema.safeParse({ ...configuration, provider: "other" }).success,
    ).toBe(false);
  });
});
