import { beforeEach, describe, expect, it, vi } from "vitest";
import { encryptConnectionCredentials } from "./connection-crypto";
import { isRevokedOAuthError, revokeProviderAccess } from "./connection-oauth";

describe("OAuth connection lifecycle", () => {
  beforeEach(() => {
    process.env.CONNECTION_ENCRYPTION_KEY =
      "test-connection-encryption-key-32-characters";
  });

  it.each([
    "outlook",
    "asana",
    "dropbox",
    "stripe",
    "jira",
    "whatsapp",
  ] as const)(
    "keeps %s grants away from unrelated revocation endpoints",
    async (key) => {
      const fetcher = vi.fn().mockResolvedValue(new Response(null));
      await revokeProviderAccess(
        key,
        encryptConnectionCredentials({ accessToken: "fixture" }),
        fetcher,
      );
      if (key === "dropbox")
        expect(fetcher.mock.calls[0]![0]).toBe(
          "https://api.dropboxapi.com/2/auth/token/revoke",
        );
      else expect(fetcher).not.toHaveBeenCalled();
    },
  );
  it("recognizes provider responses that require reconnection", () => {
    expect(isRevokedOAuthError("slack", 200, { error: "token_revoked" })).toBe(
      true,
    );
    expect(
      isRevokedOAuthError("google-sheets", 400, { error: "invalid_grant" }),
    ).toBe(true);
    expect(isRevokedOAuthError("gmail", 400, { error: "invalid_grant" })).toBe(
      true,
    );
    expect(isRevokedOAuthError("slack", 429, { error: "ratelimited" })).toBe(
      false,
    );
  });

  it("revokes Slack with the access token", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        headers: { "content-type": "application/json" },
      }),
    );
    const credentials = encryptConnectionCredentials({
      accessToken: "xoxb-access",
      refreshToken: "xoxe-refresh",
    });

    await revokeProviderAccess("slack", credentials, fetchImpl);

    expect(fetchImpl).toHaveBeenCalledWith(
      "https://slack.com/api/auth.revoke",
      expect.objectContaining({
        headers: { authorization: "Bearer xoxb-access" },
      }),
    );
  });
  it("revokes Notion at its own endpoint using the public integration's client", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({}));
    await revokeProviderAccess(
      "notion",
      encryptConnectionCredentials({
        accessToken: "notion-access",
        oauthClientId: "notion-client",
        oauthClientSecret: "notion-secret",
      }),
      fetcher,
    );
    expect(fetcher).toHaveBeenCalledWith(
      "https://api.notion.com/v1/oauth/revoke",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ token: "notion-access" }),
        headers: expect.objectContaining({
          authorization: `Basic ${Buffer.from("notion-client:notion-secret").toString("base64")}`,
          "content-type": "application/json",
        }),
      }),
    );
  });
  it("does not send legacy Notion internal tokens to an OAuth revocation endpoint", async () => {
    const fetcher = vi.fn();
    await revokeProviderAccess(
      "notion",
      encryptConnectionCredentials({ token: "legacy-token" }),
      fetcher,
    );
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("revokes Discord authorization and removes its channel webhook", async () => {
    const fetcher = vi
      .fn()
      .mockImplementation(async () => new Response(null, { status: 204 }));
    await revokeProviderAccess(
      "discord",
      encryptConnectionCredentials({
        accessToken: "discord-token",
        oauthClientId: "id",
        oauthClientSecret: "secret",
        webhookUrl: "https://discord.com/api/webhooks/123/fixture-token",
      }),
      fetcher,
    );
    expect(fetcher.mock.calls[0]![0]).toBe(
      "https://discord.com/api/oauth2/token/revoke",
    );
    expect(fetcher.mock.calls[1]![0]).toBe(
      "https://discord.com/api/webhooks/123/fixture-token",
    );
    expect(fetcher.mock.calls[1]![1].method).toBe("DELETE");
  });
  it("does not revoke the shared Telegram bot when an account is removed", async () => {
    const fetcher = vi.fn();
    await revokeProviderAccess(
      "telegram",
      encryptConnectionCredentials({
        token: "123:fixture-token",
        telegramUserId: "42",
      }),
      fetcher,
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    ["github", "https://api.github.com/applications/client/token", "DELETE"],
    ["linear", "https://api.linear.app/oauth/revoke", "POST"],
    ["todoist", "https://api.todoist.com/api/v1/revoke", "POST"],
  ] as const)(
    "revokes %s at its own endpoint",
    async (provider, endpoint, method) => {
      const fetchImpl = vi
        .fn()
        .mockResolvedValue(new Response(null, { status: 204 }));
      await revokeProviderAccess(
        provider,
        encryptConnectionCredentials({
          accessToken: "app-access",
          oauthClientId: "client",
          oauthClientSecret: "secret",
        }),
        fetchImpl,
      );
      expect(fetchImpl.mock.calls[0]![0]).toBe(endpoint);
      expect(fetchImpl.mock.calls[0]![1].method).toBe(method);
      if (provider !== "linear")
        expect(fetchImpl.mock.calls[0]![1].headers.authorization).toBe(
          `Basic ${Buffer.from("client:secret").toString("base64")}`,
        );
    },
  );
  it.each([
    "google-sheets",
    "gmail",
    "google-drive",
    "google-calendar",
    "google-docs",
    "google-forms",
  ] as const)("revokes %s with the refresh token", async (provider) => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(null));
    const credentials = encryptConnectionCredentials({
      accessToken: "google-access",
      refreshToken: "google-refresh",
    });

    await revokeProviderAccess(provider, credentials, fetchImpl);

    const [, request] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(String(request.body)).toContain("token=google-refresh");
  });
});
