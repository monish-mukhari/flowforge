import { afterEach, expect, it, vi } from "vitest";
vi.mock("../src/config", () => ({
  config: { APP_PUBLIC_URL: "https://flowforge.example", LOG_LEVEL: "silent" },
}));
import { exchangeNotion } from "../src/router/connections/oauth-notion";

const workspace = "00000000-0000-4000-8000-000000000001";
const owner = "00000000-0000-4000-8000-000000000002";
const bot = "00000000-0000-4000-8000-000000000003";
const grant = () => ({
  access_token: "notion-access",
  refresh_token: "notion-refresh",
  token_type: "bearer",
  workspace_id: workspace,
  workspace_name: "Team workspace",
  bot_id: bot,
  owner: { type: "user", user: { id: owner } },
});
const client = { clientId: "notion-client", clientSecret: "notion-secret" };
afterEach(() => vi.unstubAllGlobals());

it("exchanges the authorization code with Basic auth and binds the workspace and authorizing user", async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json(grant()));
  vi.stubGlobal("fetch", fetcher);
  const result = await exchangeNotion("one-time-code", client);
  expect(result).toMatchObject({
    externalAccountId: `${workspace}:${owner}`,
    externalAccountName: "Team workspace",
    expiresAt: null,
    scopes: [],
    credentials: {
      accessToken: "notion-access",
      refreshToken: "notion-refresh",
      workspaceId: workspace,
      botId: bot,
      ownerId: owner,
    },
  });
  const [url, init] = fetcher.mock.calls[0]!;
  expect(url).toBe("https://api.notion.com/v1/oauth/token");
  expect(init.headers.authorization).toBe(
    `Basic ${Buffer.from("notion-client:notion-secret").toString("base64")}`,
  );
  expect(init.headers["content-type"]).toBe("application/json");
  expect(JSON.parse(init.body)).toEqual({
    grant_type: "authorization_code",
    code: "one-time-code",
    redirect_uri:
      "https://flowforge.example/api/v1/connections/oauth/notion/callback",
  });
  expect(init.redirect).toBe("error");
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it.each([
  { ...grant(), workspace_id: undefined },
  { ...grant(), owner: { type: "user", user: {} } },
  { ...grant(), access_token: "" },
  { error: "invalid_grant", detail: "notion-secret" },
])(
  "rejects incomplete grants without surfacing provider secrets",
  async (body) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(body)));
    await expect(exchangeNotion("code", client)).rejects.toMatchObject({
      code: "OAUTH_EXCHANGE_FAILED",
      message: expect.not.stringContaining("notion-secret"),
    });
  },
);
it("rejects denied exchanges and hides transport details", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue(Response.json(grant(), { status: 401 }));
  vi.stubGlobal("fetch", fetcher);
  await expect(exchangeNotion("code", client)).rejects.toThrow(
    "valid workspace authorization",
  );
  fetcher.mockRejectedValue(new Error("notion-secret"));
  await expect(exchangeNotion("code", client)).rejects.toMatchObject({
    message: expect.not.stringContaining("notion-secret"),
  });
});
