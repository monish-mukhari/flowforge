import { afterEach, expect, it, vi } from "vitest";
vi.mock("../src/config", () => ({
  config: { APP_PUBLIC_URL: "https://flowforge.example", LOG_LEVEL: "silent" },
}));
import { exchangeApp } from "../src/router/connections/oauth-app-exchange";
afterEach(() => vi.unstubAllGlobals());
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

it("captures the Discord-selected channel webhook without asking for its URL", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      json({
        access_token: "discord-access",
        refresh_token: "discord-refresh",
        expires_in: 3600,
        scope: "identify webhook.incoming",
        webhook: {
          id: "111",
          token: "webhook-secret",
          channel_id: "222",
          name: "FlowForge",
        },
      }),
    )
    .mockResolvedValueOnce(json({ id: "333", username: "monish" }));
  vi.stubGlobal("fetch", fetcher);
  const result = await exchangeApp("discord", "code", "verifier", {
    clientId: "id",
    clientSecret: "secret",
  });
  expect(result.credentials).toMatchObject({
    accessToken: "discord-access",
    webhookUrl: "https://discord.com/api/webhooks/111/webhook-secret",
  });
  expect(result.externalAccountId).toBe("333:222");
  expect(fetcher.mock.calls[0]![0]).toBe(
    "https://discord.com/api/oauth2/token",
  );
});
it("rejects Discord authorization without a channel webhook", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(json({ access_token: "discord-access" }))
      .mockResolvedValueOnce(json({ id: "333" })),
  );
  await expect(
    exchangeApp("discord", "code", "verifier", {
      clientId: "id",
      clientSecret: "secret",
    }),
  ).rejects.toThrow("Choose a Discord channel");
});

it.each([
  ["github", { id: 42, login: "octocat" }, "42", "octocat"],
  [
    "linear",
    { data: { viewer: { id: "linear-user", email: "user@example.com" } } },
    "linear-user",
    "user@example.com",
  ],
  [
    "todoist",
    { user: { id: "todoist-user", email: "user@example.com" } },
    "todoist-user",
    "user@example.com",
  ],
] as const)(
  "exchanges %s credentials and verifies the account identity",
  async (provider, profile, id, name) => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        json({
          access_token: "access",
          refresh_token: "refresh",
          expires_in: 3600,
          scope: "read write",
        }),
      )
      .mockResolvedValueOnce(json(profile));
    vi.stubGlobal("fetch", fetcher);
    const result = await exchangeApp(provider, "code", "verifier", {
      clientId: "id",
      clientSecret: "secret",
    });
    expect(result.externalAccountId).toBe(id);
    expect(result.externalAccountName).toBe(name);
    expect(result.credentials).toMatchObject({
      accessToken: "access",
      refreshToken: "refresh",
    });
    expect(result.expiresAt!.getTime()).toBeGreaterThan(Date.now());
    const body = fetcher.mock.calls[0]![1].body as URLSearchParams;
    expect(body.get("code_verifier")).toBe("verifier");
    expect(body.get("redirect_uri")).toContain(`/oauth/${provider}/callback`);
    expect(fetcher.mock.calls[1]![1].headers.authorization).toBe(
      "Bearer access",
    );
    if (provider === "todoist") {
      const profileRequest = fetcher.mock.calls[1]![1];
      expect(profileRequest.headers["content-type"]).toBe(
        "application/x-www-form-urlencoded",
      );
      expect(profileRequest.body.get("resource_types")).toBe('["user"]');
    }
  },
);
it("rejects failed exchanges before fetching an identity", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue(json({ error: "invalid_grant" }, 400));
  vi.stubGlobal("fetch", fetcher);
  await expect(
    exchangeApp("linear", "bad", "verifier", {
      clientId: "id",
      clientSecret: "secret",
    }),
  ).rejects.toThrow("rejected the authorization code");
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("rejects an account response without a stable identity", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(json({ access_token: "access" }))
      .mockResolvedValueOnce(json({ login: "missing-id" })),
  );
  await expect(
    exchangeApp("github", "code", "verifier", {
      clientId: "id",
      clientSecret: "secret",
    }),
  ).rejects.toThrow("account identity");
});
