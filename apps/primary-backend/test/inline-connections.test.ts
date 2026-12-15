import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  appConnection: {
    findFirst: vi.fn(),
    findUniqueOrThrow: vi.fn(),
    updateMany: vi.fn(),
    update: vi.fn(),
    create: vi.fn(),
  },
  oAuthState: {
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    updateMany: vi.fn(),
    update: vi.fn(),
    deleteMany: vi.fn(),
    create: vi.fn(),
  },
  zap: { findMany: vi.fn(), count: vi.fn() },
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
}));
vi.mock("@repo/db/client", () => ({ default: db }));
vi.mock("../src/middleware", () => ({
  authMiddleware: (req: any, _res: any, next: () => void) => {
    req.userId = 7;
    next();
  },
}));
vi.mock("@repo/db/connection-crypto", () => ({
  encryptConnectionCredentials: (v: unknown) => JSON.stringify(v),
  decryptConnectionCredentials: (v: string) => JSON.parse(v),
}));
vi.mock("@repo/db/connection-oauth", () => ({
  getConnectionAccessToken: vi.fn().mockResolvedValue("server-token"),
  isRevokedOAuthError: vi.fn(),
  revokeProviderAccess: vi.fn(),
  ConnectionTokenError: class extends Error {},
}));
vi.mock("../src/config", () => ({
  config: {
    APP_PUBLIC_URL: "http://localhost:3000",
    LOG_LEVEL: "silent",
    GOOGLE_CLIENT_ID: "google-client",
    GOOGLE_CLIENT_SECRET: "google-secret",
    SLACK_CLIENT_ID: "client",
    SLACK_CLIENT_SECRET: "secret",
    NOTION_CLIENT_ID: "notion-client",
    NOTION_CLIENT_SECRET: "notion-secret",
  },
}));
import { connectionRouter } from "../src/router/connection";
import {
  ConnectionTokenError,
  getConnectionAccessToken,
} from "@repo/db/connection-oauth";
import { errorHandler } from "../src/errors";
const app = express();
app.use(express.json());
app.use("/connections", connectionRouter);
app.use(errorHandler);
const id = "00000000-0000-4000-8000-000000000001";
const flowId = "00000000-0000-4000-8000-000000000002";
const account = {
  id,
  userId: 7,
  connectorKey: "slack",
  externalAccountId: "T1",
  name: "Support",
  encryptedCredentials: JSON.stringify({
    accessToken: "old",
    refreshToken: "keep-refresh",
  }),
};
const state = () => ({
  id: flowId,
  userId: 7,
  connectorKey: "slack",
  popup: true,
  reconnectConnectionId: id,
  expiresAt: new Date(Date.now() + 60000),
  consumedAt: null,
  encryptedClientCredentials: null,
});
beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation(async (callback) => callback(db));
  db.appConnection.findFirst.mockResolvedValue(account);
  db.oAuthState.findUnique.mockResolvedValue(state());
  db.oAuthState.updateMany.mockResolvedValue({ count: 1 });
  db.appConnection.update.mockResolvedValue(account);
});
afterEach(() => vi.unstubAllGlobals());

describe("inline account authorization", () => {
  it("publishes Notion as a configured OAuth app", async () => {
    const response = await request(app).get("/connections/catalog");
    expect(
      response.body.connectors.find((item: any) => item.id === "notion"),
    ).toMatchObject({
      authType: "OAUTH2",
      oauthProvider: "notion",
      oauthConfigured: true,
    });
  });
  it("starts Notion's page-consent flow with user ownership and one-time state", async () => {
    db.oAuthState.create.mockResolvedValue({ id: flowId });
    const response = await request(app)
      .post("/connections/oauth/notion/start")
      .send({ popup: true });
    expect(response.status).toBe(200);
    const url = new URL(response.body.authorizationUrl);
    expect(url.origin + url.pathname).toBe(
      "https://api.notion.com/v1/oauth/authorize",
    );
    expect(url.searchParams.get("owner")).toBe("user");
    expect(url.searchParams.get("client_id")).toBe("notion-client");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "http://localhost:3000/api/v1/connections/oauth/notion/callback",
    );
    expect(url.searchParams.get("state")).toHaveLength(43);
    expect(url.searchParams.has("scope")).toBe(false);
    expect(url.searchParams.has("code_challenge")).toBe(false);
    expect(db.oAuthState.create.mock.calls[0]![0].data).toMatchObject({
      connectorKey: "notion",
      userId: 7,
      codeVerifier: null,
      popup: true,
    });
    expect(JSON.stringify(response.body)).not.toContain("notion-secret");
  });
  it.each([false, true])(
    "saves a Notion grant through the normal account flow (reconnect=%s)",
    async (reconnect) => {
      const workspace = "00000000-0000-4000-8000-000000000004";
      const owner = "00000000-0000-4000-8000-000000000005";
      db.oAuthState.findUnique.mockResolvedValue({
        ...state(),
        connectorKey: "notion",
        reconnectConnectionId: reconnect ? id : null,
      });
      db.appConnection.findFirst.mockResolvedValue({
        ...account,
        connectorKey: "notion",
        externalAccountId: `${workspace}:${owner}`,
      });
      db.appConnection.create.mockResolvedValue({
        ...account,
        connectorKey: "notion",
      });
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValue(
            Response.json({
              access_token: "new-notion-access",
              refresh_token: "new-notion-refresh",
              token_type: "bearer",
              bot_id: id,
              workspace_id: workspace,
              workspace_name: "My Notion",
              owner: { type: "user", user: { id: owner } },
            }),
          ),
      );
      const response = await request(app).get(
        `/connections/oauth/notion/callback?state=${"x".repeat(32)}&code=code`,
      );
      expect(response.headers.location).toContain("success=true");
      const saved = (
        reconnect ? db.appConnection.update : db.appConnection.create
      ).mock.calls[0]![0].data;
      expect(saved.externalAccountId).toBe(`${workspace}:${owner}`);
      expect(JSON.parse(saved.encryptedCredentials)).toMatchObject({
        accessToken: "new-notion-access",
        refreshToken: "new-notion-refresh",
      });
      expect(db.oAuthState.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            resultConnectionId: id,
            encryptedClientCredentials: null,
          }),
        }),
      );
      expect(response.headers.location).not.toContain("new-notion-access");
    },
  );
  it("rejects a Notion reconnect to a different workspace/user without replacing the account", async () => {
    db.oAuthState.findUnique.mockResolvedValue({
      ...state(),
      connectorKey: "notion",
    });
    db.appConnection.findFirst.mockResolvedValue({
      ...account,
      connectorKey: "notion",
      externalAccountId: "original-workspace:original-user",
    });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json({
            access_token: "new-access",
            token_type: "bearer",
            bot_id: id,
            workspace_id: id,
            owner: { type: "user", user: { id } },
          }),
        ),
    );
    const response = await request(app).get(
      `/connections/oauth/notion/callback?state=${"x".repeat(32)}&code=code`,
    );
    expect(response.headers.location).toContain("error=oauth_exchange_failed");
    expect(db.appConnection.update).not.toHaveBeenCalled();
    expect(db.appConnection.create).not.toHaveBeenCalled();
  });
  it("handles Notion denial and rejects reused state before exchanging tokens", async () => {
    db.oAuthState.findUnique.mockResolvedValue({
      ...state(),
      connectorKey: "notion",
      reconnectConnectionId: null,
    });
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const denied = await request(app).get(
      `/connections/oauth/notion/callback?state=${"x".repeat(32)}&error=access_denied`,
    );
    expect(denied.headers.location).toContain("error=authorization_denied");
    db.oAuthState.updateMany.mockResolvedValue({ count: 0 });
    expect(
      (
        await request(app).get(
          `/connections/oauth/notion/callback?state=${"x".repeat(32)}&code=code`,
        )
      ).status,
    ).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it.each([
    ["github", "https://github.com", "repo"],
    ["linear", "https://linear.app", "read,issues:create"],
    ["todoist", "https://app.todoist.com", "data:read_write"],
    ["discord", "https://discord.com", "identify webhook.incoming"],
  ])(
    "starts %s with its own provider, scopes, callback and PKCE",
    async (provider, origin, scope) => {
      db.oAuthState.create.mockResolvedValue({ id: flowId });
      const result = await request(app)
        .post(`/connections/oauth/${provider}/start`)
        .send({
          popup: true,
          clientId: "custom-id",
          clientSecret: "custom-secret",
        });
      expect(result.status).toBe(200);
      const url = new URL(result.body.authorizationUrl);
      expect(url.origin).toBe(origin);
      expect(url.searchParams.get("scope")).toBe(scope);
      expect(url.searchParams.get("redirect_uri")).toBe(
        `http://localhost:3000/api/v1/connections/oauth/${provider}/callback`,
      );
      expect(url.searchParams.get("code_challenge_method")).toBe("S256");
      expect(url.searchParams.has("access_type")).toBe(false);
      expect(url.searchParams.has("include_granted_scopes")).toBe(false);
      expect(
        db.oAuthState.create.mock.calls[0]![0].data.encryptedClientCredentials,
      ).toBe(
        JSON.stringify({
          clientId: "custom-id",
          clientSecret: "custom-secret",
        }),
      );
    },
  );
  it("starts Telegram with bot access, PKCE and a flow-bound nonce", async () => {
    db.oAuthState.create.mockResolvedValue({ id: flowId });
    const result = await request(app)
      .post("/connections/oauth/telegram/start")
      .send({
        popup: true,
        clientId: "123",
        clientSecret: "secret",
        botToken: "123:fixture-token",
      });
    expect(result.status).toBe(200);
    const url = new URL(result.body.authorizationUrl);
    expect(url.origin).toBe("https://oauth.telegram.org");
    expect(url.searchParams.get("scope")).toBe(
      "openid profile telegram:bot_access",
    );
    expect(url.searchParams.get("nonce")).toHaveLength(64);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(
      JSON.parse(
        db.oAuthState.create.mock.calls[0]![0].data.encryptedClientCredentials,
      ).botToken,
    ).toBe("123:fixture-token");
    expect(result.body).not.toHaveProperty("botToken");
  });
  it("starts Gmail with a separate read-only grant, PKCE, and its own callback", async () => {
    db.oAuthState.create.mockResolvedValue({ id: flowId });
    const result = await request(app)
      .post("/connections/oauth/gmail/start")
      .send({ popup: true });
    expect(result.status).toBe(200);
    const url = new URL(result.body.authorizationUrl);
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("scope")).toBe(
      "openid email https://www.googleapis.com/auth/gmail.readonly",
    );
    expect(url.searchParams.get("redirect_uri")).toContain(
      "/oauth/gmail/callback",
    );
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(
      db.oAuthState.create.mock.calls[0]![0].data.codeVerifier,
    ).toBeTruthy();
  });
  it("requests Gmail write access explicitly and preserves a write grant on reconnect", async () => {
    db.oAuthState.create.mockResolvedValue({ id: flowId });
    const write = await request(app)
      .post("/connections/oauth/gmail/start")
      .send({
        popup: true,
        requiredScopes: ["https://www.googleapis.com/auth/gmail.modify"],
      });
    expect(new URL(write.body.authorizationUrl).searchParams.get("scope")).toBe(
      "openid email https://www.googleapis.com/auth/gmail.modify",
    );
    db.appConnection.findFirst.mockResolvedValue({
      ...account,
      connectorKey: "gmail",
      scopes: ["https://www.googleapis.com/auth/gmail.modify"],
    });
    const reconnect = await request(app)
      .post("/connections/oauth/gmail/start")
      .send({ popup: true, reconnectConnectionId: id });
    expect(
      new URL(reconnect.body.authorizationUrl).searchParams.get("scope"),
    ).toContain("gmail.modify");
  });
  it("requests the Slack reaction permissions selected by the event", async () => {
    db.oAuthState.create.mockResolvedValue({ id: flowId });
    const result = await request(app)
      .post("/connections/oauth/slack/start")
      .send({
        popup: true,
        requiredScopes: ["reactions:write", "emoji:read", "channels:history"],
      });
    expect(
      new URL(result.body.authorizationUrl).searchParams.get("scope"),
    ).toContain("reactions:write");
    expect(
      new URL(result.body.authorizationUrl).searchParams.get("scope"),
    ).toContain("channels:history");
  });
  it.each(["gmail", "google-drive"])(
    "uses the %s callback when exchanging a Google code and preserves the account identity",
    async (provider) => {
      db.oAuthState.findUnique.mockResolvedValue({
        ...state(),
        connectorKey: provider,
        codeVerifier: "pkce",
      });
      db.appConnection.findFirst.mockResolvedValue({
        ...account,
        connectorKey: provider,
        externalAccountId: "google-sub",
      });
      const fetcher = vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({
            access_token: "google-token",
            scope: `openid email https://www.googleapis.com/auth/${provider === "gmail" ? "gmail" : "drive"}.readonly`,
          }),
        )
        .mockResolvedValueOnce(
          Response.json({
            sub: "google-sub",
            email: "fixture@example.invalid",
          }),
        );
      vi.stubGlobal("fetch", fetcher);
      const result = await request(app).get(
        `/connections/oauth/${provider}/callback?state=${"x".repeat(32)}&code=code`,
      );
      expect(result.status).toBe(302);
      expect(result.headers.location).toContain("success=true");
      expect(fetcher.mock.calls[0]![1].body.get("redirect_uri")).toContain(
        `/oauth/${provider}/callback`,
      );
      expect(fetcher.mock.calls[0]![1].body.get("code_verifier")).toBe("pkce");
      expect(db.appConnection.update.mock.calls[0]![0].where.id).toBe(id);
    },
  );

  it("starts Drive with event-specific scopes, its own callback and PKCE", async () => {
    db.oAuthState.create.mockResolvedValue({ id: flowId });
    const result = await request(app)
      .post("/connections/oauth/google-drive/start")
      .send({
        popup: true,
        requiredScopes: ["https://www.googleapis.com/auth/drive.file"],
      });
    expect(result.status).toBe(200);
    const url = new URL(result.body.authorizationUrl);
    expect(url.searchParams.get("scope")).toBe(
      "openid email https://www.googleapis.com/auth/drive.file",
    );
    expect(url.searchParams.get("redirect_uri")).toContain(
      "/oauth/google-drive/callback",
    );
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  });

  it("checks ownership before renaming and never returns credentials", async () => {
    db.appConnection.updateMany.mockResolvedValue({ count: 0 });
    expect(
      (await request(app).patch(`/connections/${id}`).send({ name: "New" }))
        .status,
    ).toBe(404);
    expect(db.appConnection.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id, userId: 7 } }),
    );
    db.appConnection.updateMany.mockResolvedValue({ count: 1 });
    db.appConnection.findUniqueOrThrow.mockResolvedValue(account);
    const result = await request(app)
      .patch(`/connections/${id}`)
      .send({ name: "New" });
    expect(result.status).toBe(200);
    expect(result.body.connection.encryptedCredentials).toBeUndefined();
  });
  it("denies inaccessible account options before calling the provider", async () => {
    db.appConnection.findFirst.mockResolvedValue(null);
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(
      (await request(app).get(`/connections/${id}/options?resource=channels`))
        .status,
    ).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("asks the user to reconnect when the stored grant is no longer usable", async () => {
    vi.mocked(getConnectionAccessToken).mockRejectedValueOnce(
      new ConnectionTokenError("Revoked", "TOKEN_REVOKED", true),
    );
    const result = await request(app).get(
      `/connections/${id}/options?resource=channels`,
    );
    expect(result.status).toBe(400);
    expect(result.body.error.code).toBe("CONNECTION_RECONNECT_REQUIRED");
  });
  it("filters workflow usage by the current user's access", async () => {
    db.zap.findMany.mockResolvedValue([]);
    db.zap.count.mockResolvedValue(0);
    expect(
      (await request(app).get(`/connections/${id}/workflows`)).status,
    ).toBe(200);
    const where = db.zap.findMany.mock.calls[0]![0].where;
    expect(where.OR).toEqual([
      { userId: 7 },
      { organization: { members: { some: { userId: 7 } } } },
    ]);
    expect(where.AND[0].OR[0].actions.some.metadata.equals).toBe(id);
    expect(where.AND[0].OR[1].trigger.metadata.equals).toBe(id);
  });
  it("keeps flow results private to the initiating user and removes sensitive state", async () => {
    db.oAuthState.findFirst.mockResolvedValue({
      ...state(),
      completedAt: new Date(),
      resultConnectionId: id,
      resultError: null,
      codeVerifier: "secret",
    });
    const result = await request(app).get(
      `/connections/oauth/result/${flowId}`,
    );
    expect(result.body).toEqual({
      complete: true,
      connectionId: id,
      error: null,
    });
    expect(db.oAuthState.findFirst.mock.calls[0]![0].where.userId).toBe(7);
    expect(result.headers["cache-control"]).toBe("no-store");
  });
  it("refuses reconnecting someone else's connection", async () => {
    db.appConnection.findFirst.mockResolvedValue(null);
    expect(
      (
        await request(app)
          .post("/connections/oauth/slack/start")
          .send({ popup: true, reconnectConnectionId: id })
      ).status,
    ).toBe(404);
    expect(db.oAuthState.create).not.toHaveBeenCalled();
  });
  it("reconnects the same account in place, preserving its name and refresh token", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            ok: true,
            access_token: "new-token",
            team: { id: "T1", name: "Workspace" },
            scope: "chat:write,channels:read",
          }),
        ),
      ),
    );
    const result = await request(app).get(
      `/connections/oauth/slack/callback?state=${"x".repeat(32)}&code=code`,
    );
    expect(result.status).toBe(302);
    expect(result.headers.location).toContain(
      "/connections/complete?success=true",
    );
    const update = db.appConnection.update.mock.calls[0]![0];
    expect(update.where).toEqual({ id });
    expect(update.data.name).toBeUndefined();
    expect(JSON.parse(update.data.encryptedCredentials)).toMatchObject({
      accessToken: "new-token",
      refreshToken: "keep-refresh",
    });
    expect(db.appConnection.create).not.toHaveBeenCalled();
    expect(db.oAuthState.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          resultConnectionId: id,
          encryptedClientCredentials: null,
          codeVerifier: null,
        }),
      }),
    );
  });
  it("keeps the old connection unchanged if the user authorizes a different workspace", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            ok: true,
            access_token: "wrong-token",
            team: { id: "T2", name: "Other" },
          }),
        ),
      ),
    );
    const result = await request(app).get(
      `/connections/oauth/slack/callback?state=${"x".repeat(32)}&code=code`,
    );
    expect(result.headers.location).toContain("error=oauth_exchange_failed");
    expect(db.appConnection.update).not.toHaveBeenCalled();
    expect(db.appConnection.create).not.toHaveBeenCalled();
  });
  it("does not exchange a reused or denied OAuth authorization", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    db.oAuthState.updateMany.mockResolvedValue({ count: 0 });
    expect(
      (
        await request(app).get(
          `/connections/oauth/slack/callback?state=${"x".repeat(32)}&code=code`,
        )
      ).status,
    ).toBe(400);
    db.oAuthState.updateMany.mockResolvedValue({ count: 1 });
    const denied = await request(app).get(
      `/connections/oauth/slack/callback?state=${"x".repeat(32)}&error=access_denied`,
    );
    expect(denied.headers.location).toContain("error=authorization_denied");
    expect(fetch).not.toHaveBeenCalled();
  });
});
