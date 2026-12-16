import { afterEach, it, expect, vi } from "vitest";
import { intelligenceRuntimes } from "./execute";
import type { HostActionContext } from "../../host-types";
const request = vi.fn();
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
function run(
  key: keyof typeof intelligenceRuntimes,
  event: string,
  fields: Record<string, string> = {},
) {
  vi.stubGlobal("fetch", request);
  const ctx: HostActionContext = {
    actionMetadata: {
      connectionId: "00000000-0000-4000-8000-000000000001",
      event,
      ...fields,
    },
    runMetadata: {},
    parse: (s) => s,
    idempotencyKey: "test",
    connectionCredentials: async () => ({ token: "fixture-key" }),
    sendEmail: vi.fn(),
    sendSol: vi.fn(),
    solanaWallet: vi.fn(),
  };
  return intelligenceRuntimes[key].versions[1]!(ctx);
}
it.each(["anthropic", "openrouter", "groq", "mistral", "ollama"] as const)(
  "normalizes %s text",
  async (key) => {
    request.mockResolvedValueOnce(
      Response.json({
        choices: [{ message: { content: "hello" } }],
        content: [{ type: "text", text: "hello" }],
        message: { content: "hello" },
      }),
    );
    expect(
      await run(key, "generate", { model: "fixture", prompt: "greet" }),
    ).toMatchObject({ text: "hello" });
    expect(request.mock.calls[0]![1].redirect).toBe("error");
  },
);
it("normalizes speech and voice metadata", async () => {
  request.mockResolvedValueOnce(
    Response.json({
      results: { channels: [{ alternatives: [{ transcript: "ready" }] }] },
    }),
  );
  expect(
    await run("deepgram", "transcribe", {
      url: "https://example.invalid/audio.mp3",
    }),
  ).toEqual({ text: "ready" });
  request.mockResolvedValueOnce(
    Response.json({ voices: [{ voice_id: "one", name: "Example" }] }),
  );
  expect(await run("elevenlabs", "voices")).toEqual({
    items: [{ id: "one", name: "Example" }],
  });
});
it("keeps vector keys on their respective providers", async () => {
  request.mockResolvedValueOnce(Response.json({ host: "example.invalid" }));
  await expect(
    run("pinecone", "query", { index: "demo", vector: "[0.1,0.2]" }),
  ).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
  vi.stubEnv("QDRANT_CLOUD_URL", "https://example.cloud.qdrant.io:6333");
  request.mockResolvedValueOnce(Response.json({ result: { points: [] } }));
  expect(
    await run("qdrant", "query", { collection: "test", vector: "[0.1,0.2]" }),
  ).toEqual({ items: [] });
});
