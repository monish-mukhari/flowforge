import { afterEach, expect, it, vi } from "vitest";
import { runtime } from "./execute";
import { parse } from "../../../../../apps/worker/src/parser";
const pageId = "00000000-0000-4000-8000-000000000001";
const request = vi.fn();
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
function run(event: string, fields = {}) {
  return runtime.versions[1]({
    actionMetadata: { connectionId: pageId, event, ...fields },
    runMetadata: { title: 'Hello "Ada"' },
    parse,
    idempotencyKey: "fixture",
    connectionCredentials: async () => ({ token: "fixture-token" }),
  });
}
it("creates a page with safely escaped mapped properties and the pinned API version", async () => {
  vi.stubGlobal("fetch", request);
  request.mockResolvedValue(
    Response.json({
      object: "page",
      id: pageId,
      url: "https://notion.so/example",
      properties: {},
    }),
  );
  expect(
    await run("create_page", {
      parentType: "data_source_id",
      parentId: pageId,
      properties: '{"Name":{"title":[{"text":{"content":"{title}"}}]}}',
    }),
  ).toMatchObject({ pageId });
  const [url, init] = request.mock.calls[0]!;
  expect(url).toBe("https://api.notion.com/v1/pages");
  expect(init.headers["Notion-Version"]).toBe("2025-09-03");
  expect(JSON.parse(init.body)).toEqual({
    parent: { data_source_id: pageId },
    properties: { Name: { title: [{ text: { content: 'Hello "Ada"' } }] } },
  });
});
it("updates properties with PATCH and tests credentials with a read", async () => {
  vi.stubGlobal("fetch", request);
  request.mockImplementation((url: string) =>
    Promise.resolve(
      Response.json({
        object: url.endsWith("users/me") ? "user" : "page",
        id: pageId,
      }),
    ),
  );
  await run("update_page", {
    pageId,
    properties: '{"Done":{"checkbox":true}}',
  });
  expect(request.mock.calls[0]![1].method).toBe("PATCH");
  await runtime.test("fixture-token");
  expect(request.mock.calls[1]![1].method).toBe("GET");
});
it("normalizes permission failures and hides secrets on uncertain writes", async () => {
  vi.stubGlobal("fetch", request);
  request.mockResolvedValue(
    new Response("private provider details", { status: 403 }),
  );
  await expect(run("get_page", { pageId })).rejects.toThrow("permissions");
  request.mockRejectedValue(new Error("fixture-token"));
  await expect(
    run("update_page", { pageId, properties: '{"Done":{"checkbox":true}}' }),
  ).rejects.toMatchObject({
    code: "PROVIDER_WRITE_UNCERTAIN",
    message: expect.not.stringContaining("fixture-token"),
  });
});
