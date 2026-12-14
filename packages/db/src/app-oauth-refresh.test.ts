import { beforeEach, expect, it, vi } from "vitest";
const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
  appConnection: { findFirst: vi.fn(), update: vi.fn() },
}));
vi.mock("./index", () => ({ default: db }));
vi.mock("./connection-crypto", () => ({
  encryptConnectionCredentials: JSON.stringify,
  decryptConnectionCredentials: JSON.parse,
}));
import { getConnectionAccessToken } from "./connection-oauth";
beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation(async (callback) => callback(db));
  db.$queryRaw.mockResolvedValue([{ id: "connection" }]);
});
it.each([
  ["linear", "https://api.linear.app/oauth/token"],
  ["todoist", "https://api.todoist.com/oauth/access_token"],
  ["discord", "https://discord.com/api/oauth2/token"],
] as const)(
  "refreshes %s with its own client and saves rotated credentials",
  async (provider, endpoint) => {
    db.appConnection.findFirst.mockResolvedValue({
      id: "connection",
      expiresAt: new Date(0),
      encryptedCredentials: JSON.stringify({
        accessToken: "old",
        refreshToken: "old-refresh",
        oauthClientId: "own-id",
        oauthClientSecret: "own-secret",
      }),
    });
    const fetcher = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          access_token: "fresh",
          refresh_token: "rotated",
          expires_in: 3600,
        }),
      ),
    );
    expect(
      await getConnectionAccessToken({
        connectionId: "connection",
        connectorKey: provider,
        clients: { google: { clientId: "wrong", clientSecret: "wrong" } },
        fetchImpl: fetcher,
      }),
    ).toBe("fresh");
    expect(fetcher.mock.calls[0]![0]).toBe(endpoint);
    const body = fetcher.mock.calls[0]![1].body as URLSearchParams;
    expect(body.get("client_id")).toBe("own-id");
    expect(body.get("client_secret")).toBe("own-secret");
    expect(body.get("refresh_token")).toBe("old-refresh");
    const stored = JSON.parse(
      db.appConnection.update.mock.calls[0]![0].data.encryptedCredentials,
    );
    expect(stored).toMatchObject({
      accessToken: "fresh",
      refreshToken: "rotated",
      oauthClientId: "own-id",
    });
  },
);
it("marks a rejected refresh as revoked without replacing credentials", async () => {
  db.appConnection.findFirst.mockResolvedValue({
    id: "connection",
    expiresAt: new Date(0),
    encryptedCredentials: JSON.stringify({
      accessToken: "old",
      refreshToken: "revoked",
    }),
  });
  const fetcher = vi
    .fn()
    .mockResolvedValue(
      new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }),
    );
  await expect(
    getConnectionAccessToken({
      connectionId: "connection",
      connectorKey: "linear",
      clients: { linear: { clientId: "id", clientSecret: "secret" } },
      fetchImpl: fetcher,
    }),
  ).rejects.toMatchObject({ code: "invalid_grant", revoked: true });
  expect(db.appConnection.update).toHaveBeenCalledWith({
    where: { id: "connection" },
    data: { status: "REVOKED", lastError: "linear token refresh failed" },
  });
});
it("uses a non-expiring GitHub token without a refresh request", async () => {
  db.appConnection.findFirst.mockResolvedValue({
    id: "connection",
    expiresAt: null,
    encryptedCredentials: JSON.stringify({ accessToken: "github-token" }),
  });
  const fetcher = vi.fn();
  expect(
    await getConnectionAccessToken({
      connectionId: "connection",
      connectorKey: "github",
      fetchImpl: fetcher,
    }),
  ).toBe("github-token");
  expect(fetcher).not.toHaveBeenCalled();
});
