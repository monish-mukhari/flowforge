import { it, expect, vi, afterEach } from "vitest";
import { executeConnectorAction } from "./connector-executors";
import { testTokenConnection } from "@repo/connectors/token-runtimes";
import {
  tokenApps,
  tokenConnection,
  type TokenApp,
} from "@repo/connectors/token-connections";

const { findFirst, decrypt } = vi.hoisted(() => ({
  findFirst: vi.fn(),
  decrypt: vi.fn(),
}));
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@repo/db/connection-oauth", () => ({
  getConnectionAccessToken: refresh,
}));
vi.mock("@repo/db/client", () => ({
  default: { appConnection: { findFirst } },
}));
vi.mock("@repo/db/connection-crypto", () => ({
  decryptConnectionCredentials: decrypt,
}));
const connectionId = "00000000-0000-4000-8000-000000000001";
const tokens = {
  mysql: "fixture",
  postgresql: "fixture",
  anthropic: "fixture-key",
  groq: "fixture-key",
  mistral: "fixture-key",
  ollama: "fixture-key",
  openrouter: "fixture-key",
  elevenlabs: "fixture-key",
  deepgram: "fixture-key",
  pinecone: "fixture-key",
  qdrant: "fixture-key",
  notion: "fixture-key",
  github: "fixture-key",
  linear: "fixture-key",
  todoist: "fixture-key",
  telegram: "123:fixture-key",
  discord: "https://discord.com/api/webhooks/123/fixture-key",
};
const request = vi.fn();
it("executes Notion actions with the saved OAuth grant resolved and refreshed by the host", async () => {
  vi.stubGlobal("fetch", request);
  findFirst.mockResolvedValue({
    id: connectionId,
    userId: 1,
    encryptedCredentials: "sealed",
  });
  decrypt.mockReturnValue({
    accessToken: "old-notion",
    refreshToken: "notion-refresh",
  });
  refresh.mockResolvedValue("fresh-notion");
  request.mockResolvedValue(
    Response.json({ object: "page", id: connectionId, properties: {} }),
  );
  await executeConnectorAction({
    actionType: "notion",
    connectorVersion: 1,
    userId: 1,
    idempotencyKey: "fixture",
    actionMetadata: { connectionId, event: "get_page", pageId: connectionId },
    runMetadata: {},
  });
  expect(refresh).toHaveBeenCalledWith({
    connectionId,
    connectorKey: "notion",
    userId: 1,
  });
  expect(request.mock.calls[0]![1].headers.Authorization).toBe(
    "Bearer fresh-notion",
  );
});
it("uses the Discord webhook returned by OAuth when sending a message", async () => {
  vi.stubGlobal("fetch", request);
  findFirst.mockResolvedValue({
    id: connectionId,
    userId: 1,
    encryptedCredentials: "sealed",
  });
  decrypt.mockReturnValue({
    accessToken: "old",
    webhookUrl: "https://discord.com/api/webhooks/123/fixture-key",
  });
  refresh.mockResolvedValue("fresh-access");
  request.mockResolvedValue(
    new Response(
      JSON.stringify({
        id: "message",
        channel_id: "channel",
        content: "hello",
      }),
    ),
  );
  await executeConnectorAction({
    actionType: "discord",
    connectorVersion: 1,
    userId: 1,
    idempotencyKey: "test",
    actionMetadata: { connectionId, event: "send_message", text: "hello" },
    runMetadata: {},
  });
  expect(request.mock.calls[0]![0]).toBe(
    "https://discord.com/api/webhooks/123/fixture-key?wait=true",
  );
  expect(refresh).toHaveBeenCalledWith({
    connectionId,
    connectorKey: "discord",
    userId: 1,
  });
});
it("defaults Telegram messages to the account linked during sign-in", async () => {
  vi.stubGlobal("fetch", request);
  findFirst.mockResolvedValue({ encryptedCredentials: "sealed" });
  decrypt.mockReturnValue({ token: "123:fixture-key", telegramUserId: "42" });
  request.mockResolvedValue(
    new Response(
      JSON.stringify({
        ok: true,
        result: { message_id: 1, chat: { id: 42 }, text: "hello" },
      }),
    ),
  );
  await executeConnectorAction({
    actionType: "telegram",
    connectorVersion: 1,
    userId: 1,
    idempotencyKey: "test",
    actionMetadata: { connectionId, event: "send_message", text: "hello" },
    runMetadata: {},
  });
  expect(JSON.parse(request.mock.calls[0]![1].body).chat_id).toBe("42");
  expect(refresh).not.toHaveBeenCalled();
});
function run(app: TokenApp, event: string, fields: Record<string, string>) {
  vi.stubGlobal("fetch", request);
  findFirst.mockResolvedValue({ encryptedCredentials: "sealed" });
  decrypt.mockReturnValue({ token: tokens[app] });
  return executeConnectorAction({
    actionType: app,
    connectorVersion: 1,
    userId: 1,
    idempotencyKey: "test",
    actionMetadata: { connectionId, event, ...fields },
    runMetadata: { title: 'Hello "Ada"' },
  });
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
it.each([
  [
    "github",
    "get_issue",
    { repository: "team/app", number: "4" },
    { id: 1, number: 4 },
  ],
  ["linear", "teams", {}, { data: { teams: { nodes: [] } } }],
  ["todoist", "get_task", { taskId: "4" }, { id: "4", content: "Task" }],
] as const)(
  "executes %s with the refreshed OAuth token",
  async (app, event, fields, response) => {
    vi.stubGlobal("fetch", request);
    findFirst.mockResolvedValue({
      id: connectionId,
      userId: 2,
      encryptedCredentials: "sealed",
    });
    decrypt.mockReturnValue({ accessToken: "expired-token" });
    refresh.mockResolvedValue("fresh-token");
    request.mockResolvedValue(new Response(JSON.stringify(response)));
    await executeConnectorAction({
      actionType: app,
      connectorVersion: 1,
      userId: 1,
      idempotencyKey: "test",
      actionMetadata: { connectionId, event, ...fields },
      runMetadata: {},
    });
    expect(refresh).toHaveBeenCalledWith({
      connectionId,
      connectorKey: app,
      userId: 2,
    });
    expect(request.mock.calls[0]![1].headers.Authorization).toBe(
      "Bearer fresh-token",
    );
  },
);
const cases: [
  TokenApp,
  string,
  Record<string, string>,
  string,
  unknown,
  Record<string, unknown>,
][] = [
  [
    "github",
    "create_issue",
    { repository: "team/app", title: "{title}" },
    "/repos/team/app/issues",
    { id: 1, number: 4 },
    { number: 4 },
  ],
  [
    "github",
    "get_issue",
    { repository: "team/app", number: "4" },
    "/issues/4",
    { id: 1, number: 4, title: "Issue" },
    { title: "Issue" },
  ],
  [
    "github",
    "comment",
    { repository: "team/app", number: "4", text: "{title}" },
    "/issues/4/comments",
    { id: 2, body: "hello" },
    { number: 4, body: "hello" },
  ],
  [
    "linear",
    "teams",
    {},
    "/graphql",
    { data: { teams: { nodes: [{ id: "a" }] } } },
    { count: 1 },
  ],
  [
    "linear",
    "get_issue",
    { issueId: "ENG-1" },
    "/graphql",
    { data: { issue: { id: "a" } } },
    { id: "a" },
  ],
  [
    "linear",
    "create_issue",
    { teamId: "abc", title: "{title}" },
    "/graphql",
    { data: { issueCreate: { success: true, issue: { id: "abc" } } } },
    { id: "abc" },
  ],
  [
    "todoist",
    "create_task",
    { title: "{title}" },
    "/api/v1/tasks",
    { id: "a" },
    { taskId: "a" },
  ],
  [
    "todoist",
    "get_task",
    { taskId: "a" },
    "/tasks/a",
    { id: "a", content: "Example" },
    { title: "Example" },
  ],
  [
    "todoist",
    "close",
    { taskId: "a" },
    "/tasks/a/close",
    null,
    { completed: true },
  ],
  [
    "todoist",
    "reopen",
    { taskId: "a" },
    "/tasks/a/reopen",
    null,
    { completed: false },
  ],
  [
    "telegram",
    "get_chat",
    { chatId: "-123" },
    "/getChat",
    { ok: true, result: { id: -123, title: "Chat" } },
    { chatId: "-123" },
  ],
  [
    "telegram",
    "send_message",
    { chatId: "-123", text: "{title}" },
    "/sendMessage",
    { ok: true, result: { chat: { id: -123 }, message_id: 3 } },
    { messageId: 3 },
  ],
  [
    "discord",
    "send_message",
    { text: "{title}" },
    "?wait=true",
    { id: "123", channel_id: "4" },
    { messageId: "123" },
  ],
];
it.each(cases)(
  "%s %s uses saved credentials and returns mappable data",
  async (app, event, fields, path, response, expected) => {
    request.mockResolvedValue(
      response ? Response.json(response) : new Response(null, { status: 204 }),
    );
    const output = await run(app, event, fields);
    expect(output).toMatchObject(expected);
    expect(JSON.stringify(output)).not.toContain("fixture-key");
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ connectorKey: app, id: connectionId }),
      }),
    );
    const [url, options] = request.mock.calls[0]!;
    expect(url.endsWith(path)).toBe(true);
    expect(options.redirect).toBe("error");
    if (fields.title || fields.text)
      expect(options.body).toContain(JSON.stringify('Hello "Ada"'));
    if (app === "discord")
      expect(JSON.parse(options.body).allowed_mentions).toEqual({ parse: [] });
    if (app === "linear")
      expect(options.headers.Authorization).toBe(tokens.linear);
    if (app === "github" || app === "todoist")
      expect(options.headers.Authorization).toBe("Bearer fixture-key");
  },
);
it.each(tokenApps.filter((key) => key !== "postgresql" && key !== "mysql"))(
  "checks %s credentials without sending a message or creating a record",
  async (app) => {
    vi.stubGlobal("fetch", request);
    request.mockResolvedValue(
      Response.json({
        id: "1",
        object: "user",
        results: [],
        data: { viewer: { id: "1" } },
        ok: true,
        result: { id: 1 },
      }),
    );
    if (app === "qdrant")
      vi.stubEnv("QDRANT_CLOUD_URL", "https://example.cloud.qdrant.io");
    try {
      await testTokenConnection(app, tokens[app]);
    } finally {
      vi.unstubAllEnvs();
    }
    const [, options] = request.mock.calls[0]!;
    if (app === "linear")
      expect(JSON.parse(options.body).query).toContain("viewer");
    else expect(options.method).toBe("GET");
  },
);
it("rejects arbitrary webhook destinations, extra secrets and invalid mapped repository paths", async () => {
  expect(
    tokenConnection.safeParse({
      connectorKey: "discord",
      name: "x",
      credentials: { token: "https://example.com/api/webhooks/123/key" },
    }).success,
  ).toBe(false);
  await expect(
    run("github", "create_issue", { repository: "{title}", title: "ok" }),
  ).rejects.toThrow("owner/repository");
  await expect(
    run("discord", "send_message", { text: "Hello", token: "secret" }),
  ).rejects.toThrow("Connections");
  expect(request).not.toHaveBeenCalled();
});
it("hides credentials and prevents automatic retries on ambiguous writes", async () => {
  request.mockRejectedValue(new Error(tokens.discord));
  const error = await run("discord", "send_message", { text: "Hello" }).catch(
    (e) => e,
  );
  expect(error.code).toBe("PROVIDER_WRITE_UNCERTAIN");
  expect(error.message).not.toContain("fixture-key");
});

it.each([
  [
    "github",
    "repositories",
    {},
    [{ id: 1, full_name: "demo/project", html_url: "fixture" }],
    { items: [{ id: 1, name: "demo/project", url: "fixture" }] },
  ],
  [
    "linear",
    "issues",
    {},
    { data: { issues: { nodes: [{ id: "123" }] } } },
    { items: [{ id: "123" }] },
  ],
  [
    "discord",
    "channel",
    {},
    { channel_id: "123", guild_id: "456", name: "channel", token: "hidden" },
    { channelId: "123", guildId: "456", name: "channel" },
  ],
  [
    "telegram",
    "member_count",
    { chatId: "123" },
    { ok: true, result: 14 },
    { count: 14 },
  ],
  [
    "todoist",
    "projects",
    {},
    { results: [{ id: "5", name: "Inbox" }] },
    { items: [{ id: "5", name: "Inbox" }] },
  ],
  [
    "notion",
    "get_block",
    { pageId: connectionId },
    {
      id: "b1",
      type: "paragraph",
      has_children: true,
      paragraph: { rich_text: [{ plain_text: "test" }] },
    },
    { id: "b1", type: "paragraph", hasChildren: true, text: "test" },
  ],
] as [TokenApp, string, Record<string, string>, unknown, unknown][])(
  "reads %s resources without returning credentials",
  async (app, event, fields, data, result) => {
    request.mockResolvedValue(Response.json(data));
    expect(await run(app, event, fields)).toEqual(result);
  },
);
