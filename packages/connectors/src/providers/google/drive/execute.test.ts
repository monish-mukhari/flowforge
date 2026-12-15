import { afterEach, expect, it, vi } from "vitest";
import { runtime } from "./runtime";
import { DRIVE_FILE, DRIVE_READ } from "./definition";
import { oauthService } from "../../../credentials";
const request = vi.fn();
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
const run = (metadata: Record<string, string>) =>
  runtime.versions[1]!({
    token: "private-token",
    metadata,
    idempotencyKey: "fixture",
  });
const file = { id: "abc", name: "report.csv", mimeType: "text/csv" };
it("bounds file search and forwards pagination without losing the query", async () => {
  vi.stubGlobal("fetch", request);
  request.mockResolvedValue(
    Response.json({ files: [file], nextPageToken: "next" }),
  );
  expect(
    await run({
      event: "find_files",
      query: "name = 'report.csv'",
      pageToken: "page2",
    }),
  ).toMatchObject({ items: [{ fileId: "abc" }], nextPageToken: "next" });
  const url = request.mock.calls[0]![0] as URL;
  expect(url.searchParams.get("pageToken")).toBe("page2");
  expect(url.searchParams.get("pageSize")).toBe("100");
  expect(url.searchParams.get("q")).toBe(
    "trashed = false and (name = 'report.csv')",
  );
});
it("uploads content and metadata together and downloads bytes as Base64", async () => {
  vi.stubGlobal("fetch", request);
  request
    .mockResolvedValueOnce(Response.json(file))
    .mockResolvedValueOnce(new Response(new Uint8Array([0, 255, 10])));
  await run({
    event: "upload_file",
    name: 'report "Ada".csv',
    content: "नमस्ते",
    encoding: "utf8",
  });
  const [url, init] = request.mock.calls[0]!;
  expect(url.pathname).toBe("/upload/drive/v3/files");
  expect(init.method).toBe("POST");
  expect(init.body).toContain(Buffer.from("नमस्ते").toString("base64"));
  expect(init.body).toContain(JSON.stringify('report "Ada".csv'));
  expect(await run({ event: "download_file", fileId: "abc" })).toEqual({
    fileId: "abc",
    content: "AP8K",
    encoding: "base64",
    size: 3,
  });
});
it("rejects oversized downloads and invalid or oversized uploads", async () => {
  vi.stubGlobal("fetch", request);
  request.mockResolvedValue(new Response("x".repeat(32769)));
  await expect(
    run({ event: "download_file", fileId: "abc" }),
  ).rejects.toMatchObject({ code: "PROVIDER_RESPONSE_TOO_LARGE" });
  await expect(
    run({
      event: "upload_file",
      name: "a",
      encoding: "base64",
      content: "invalid!",
    }),
  ).rejects.toThrow("Base64");
  await expect(
    run({
      event: "upload_file",
      name: "a",
      encoding: "utf8",
      content: "x".repeat(32769),
    }),
  ).rejects.toThrow("32 KiB");
  expect(request).toHaveBeenCalledTimes(1);
});
it("normalizes permission and uncertain-write failures without exposing tokens", async () => {
  vi.stubGlobal("fetch", request);
  request.mockResolvedValue(new Response(null, { status: 403 }));
  await expect(run({ event: "get_file", fileId: "abc" })).rejects.toMatchObject(
    { code: "CONNECTION_PERMISSIONS_REQUIRED" },
  );
  request.mockRejectedValue(new Error("private-token"));
  await expect(
    run({ event: "upload_file", name: "a", encoding: "utf8" }),
  ).rejects.toMatchObject({
    code: "PROVIDER_WRITE_UNCERTAIN",
    message: expect.not.stringContaining("private-token"),
  });
});
it("requests Drive permissions separately from Gmail and Sheets", () => {
  const service = oauthService("google-drive")!;
  expect(service.family).toBe("google");
  expect(service.scopes([DRIVE_FILE], [])).toEqual([
    "openid",
    "email",
    DRIVE_FILE,
  ]);
  expect(service.scopes([DRIVE_READ], [DRIVE_FILE])).toEqual([
    "openid",
    "email",
    DRIVE_READ,
    DRIVE_FILE,
  ]);
  expect(service.scopes([], [])).toContain(DRIVE_READ);
});
