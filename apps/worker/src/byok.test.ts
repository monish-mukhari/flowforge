import { afterEach, describe, expect, it, vi } from "vitest";
import prisma from "@repo/db/client";
import { encryptConnectionCredentials } from "@repo/db/connection-crypto";
import { executeConnectorAction } from "./connector-executors";
import { generateText } from "@repo/ai/client";

vi.mock("@repo/db/client", () => ({
  default: { appConnection: { findFirst: vi.fn() } },
}));
vi.mock("@repo/ai/client", async (original) => ({
  ...(await original<typeof import("@repo/ai/client")>()),
  generateText: vi.fn(),
}));
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});
const connectionId = crypto.randomUUID();
const action = {
  actionType: "ai",
  connectorVersion: 1,
  userId: 42,
  idempotencyKey: "test:0",
  actionMetadata: {
    tier: "byok",
    provider: "gemini",
    connectionId,
    instructions: "Summarise",
    input: "Hello",
  },
  runMetadata: {},
};
describe("Jona BYOK execution", () => {
  it("loads only a permitted encrypted AI connection and uses its key", async () => {
    vi.stubEnv("GEMINI_API_KEY", "managed-secret-must-not-be-used");
    vi.mocked(prisma.appConnection.findFirst).mockResolvedValue({
      encryptedCredentials: encryptConnectionCredentials({
        provider: "gemini",
        apiKey: "user-secret",
      }),
    } as never);
    vi.mocked(generateText).mockResolvedValue({
      text: "Hello",
      usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
    } as never);
    const output = await executeConnectorAction(action);
    expect(prisma.appConnection.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: connectionId,
          connectorKey: "ai",
          status: { not: "REVOKED" },
          OR: expect.arrayContaining([{ userId: 42 }]),
        }),
      }),
    );
    expect(generateText).toHaveBeenCalledWith(
      expect.objectContaining({ apiKey: "user-secret" }),
    );
    expect(output).toMatchObject({
      billing: { tier: "byok", credits: 1, mode: "byok" },
    });
    expect(JSON.stringify(output)).not.toContain("secret");
  });
  it("rejects inaccessible or revoked connections without calling the provider", async () => {
    vi.mocked(prisma.appConnection.findFirst).mockResolvedValue(null);
    await expect(executeConnectorAction(action)).rejects.toThrow(
      "Active ai connection not found",
    );
    expect(generateText).not.toHaveBeenCalled();
  });
  it("rejects keys from a different provider", async () => {
    vi.mocked(prisma.appConnection.findFirst).mockResolvedValue({
      encryptedCredentials: encryptConnectionCredentials({
        provider: "openai",
        apiKey: "user-secret",
      }),
    } as never);
    await expect(executeConnectorAction(action)).rejects.toThrow(
      "JONA_CONNECTION_MISMATCH",
    );
    expect(generateText).not.toHaveBeenCalled();
  });
});
