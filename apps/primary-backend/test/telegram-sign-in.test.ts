import { createHash, generateKeyPairSync } from "node:crypto";
import jwt from "jsonwebtoken";
import { afterEach, expect, it, vi } from "vitest";
vi.mock("../src/config", () => ({
  config: { APP_PUBLIC_URL: "https://flowforge.example", LOG_LEVEL: "silent" },
}));
import { exchangeTelegram } from "../src/router/connections/oauth-telegram";

const { publicKey, privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const publicJwk = {
  ...publicKey.export({ format: "jwk" }),
  kid: "telegram-key",
  use: "sig",
};
const client = {
  clientId: "123",
  clientSecret: "secret",
  botToken: "123:fixture-token",
};
const nonce = createHash("sha256").update("verifier").digest("hex");
const json = (body: unknown) => new Response(JSON.stringify(body));
function sign(overrides: Record<string, unknown> = {}) {
  return jwt.sign(
    {
      iss: "https://oauth.telegram.org",
      aud: "123",
      sub: "subject-42",
      id: 42,
      preferred_username: "monish",
      nonce,
      exp: Math.floor(Date.now() / 1000) + 3600,
      ...overrides,
    },
    privateKey,
    { algorithm: "RS256", keyid: "telegram-key" },
  );
}
function mockFlow(idToken: string, botId = 123, scope?: string) {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      json({ id_token: idToken, ...(scope === undefined ? {} : { scope }) }),
    )
    .mockResolvedValueOnce(json({ keys: [publicJwk] }))
    .mockResolvedValueOnce(json({ ok: true, result: { id: botId } }));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}
afterEach(() => vi.unstubAllGlobals());
it("saves a verified login when optional bot messaging consent is absent", async () => {
  mockFlow(sign(), 123, "openid profile");
  const result = await exchangeTelegram("code", "verifier", client);
  expect(result.externalAccountId).toBe("subject-42");
  expect(result.credentials.telegramUserId).toBe("42");
  expect(result.scopes).toEqual(["openid", "profile"]);
});
it("preserves explicit bot messaging consent without inventing grants", async () => {
  mockFlow(sign(), 123, "openid profile telegram:bot_access");
  expect((await exchangeTelegram("code", "verifier", client)).scopes).toContain(
    "telegram:bot_access",
  );
});

it("verifies Telegram identity and saves the messaging bot with the linked chat", async () => {
  const fetcher = mockFlow(sign());
  const result = await exchangeTelegram("code", "verifier", client);
  expect(result.externalAccountId).toBe("subject-42");
  expect(result.externalAccountName).toBe("monish");
  expect(result.credentials).toMatchObject({
    token: "123:fixture-token",
    telegramUserId: "42",
  });
  expect(result.credentials).not.toHaveProperty("accessToken");
  expect(result.expiresAt).toBeNull();
  expect(fetcher.mock.calls[0]![1].headers.authorization).toBe(
    `Basic ${Buffer.from("123:secret").toString("base64")}`,
  );
  expect(fetcher.mock.calls[0]![1].body.get("code_verifier")).toBe("verifier");
  expect(fetcher.mock.calls[2]![0]).toBe(
    "https://api.telegram.org/bot123:fixture-token/getMe",
  );
});
it.each([
  { aud: "other-client" },
  { iss: "https://attacker.example" },
  { exp: 1 },
  { nonce: "other-flow" },
  { id: undefined },
])(
  "rejects invalid signed claims before accessing the bot: %j",
  async (claims) => {
    const fetcher = mockFlow(sign(claims));
    await expect(
      exchangeTelegram("code", "verifier", client),
    ).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(2);
  },
);
it("rejects a token signed with another key", async () => {
  const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const token = jwt.sign(
    { iss: "https://oauth.telegram.org", aud: "123", sub: "42", id: 42, nonce },
    other.privateKey,
    { algorithm: "RS256", keyid: "telegram-key", expiresIn: 3600 },
  );
  const fetcher = mockFlow(token);
  await expect(exchangeTelegram("code", "verifier", client)).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("rejects a messaging bot that differs from the login app", async () => {
  mockFlow(sign(), 456);
  await expect(exchangeTelegram("code", "verifier", client)).rejects.toThrow(
    "must belong to the bot",
  );
});
it("requires the app's bot credential before contacting Telegram", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  await expect(
    exchangeTelegram("code", "verifier", {
      clientId: "123",
      clientSecret: "secret",
    }),
  ).rejects.toThrow("bot token");
  expect(fetcher).not.toHaveBeenCalled();
});
