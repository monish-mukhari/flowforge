import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ lookup: vi.fn(), request: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup: mocks.lookup }));
vi.mock("node:https", () => ({ request: mocks.request }));
import {
  fetchPublicJson,
  pollRecords,
  publicAddress,
  recordIdentity,
} from "./polling";
beforeEach(() => {
  vi.clearAllMocks();
  mocks.lookup.mockResolvedValue([{ address: "8.8.8.8", family: 4 }]);
  respond(200, '{"ok":true}');
});
function respond(status: number, body: string) {
  mocks.request.mockImplementation((_url, _options, callback) => {
    const req = new EventEmitter() as EventEmitter & {
      end: () => void;
      destroy: (error: Error) => void;
    };
    req.end = () => {
      const response = new PassThrough() as PassThrough & {
        statusCode: number;
      };
      response.statusCode = status;
      callback(response);
      response.end(body);
    };
    req.destroy = (error) => {
      req.emit("error", error);
    };
    return req;
  });
}
describe("bounded JSON polling", () => {
  it("rejects IPv6 transition routes to private addresses", () => {
    expect(publicAddress("2001::7f00:1")).toBe(false);
    expect(publicAddress("2002:7f00:1::1")).toBe(false);
    expect(publicAddress("2001:4860:4860::8888")).toBe(true);
  });
  it("ignores object key order when identifying unchanged JSON records", () => {
    expect(recordIdentity({ a: 1, b: { c: 2, d: 3 } }, "")).toBe(
      recordIdentity({ b: { d: 3, c: 2 }, a: 1 }, ""),
    );
  });
  it.each([
    "127.0.0.1",
    "10.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "192.168.1.1",
    "100.64.0.1",
    "198.18.0.1",
    "224.0.0.1",
    "::1",
    "::ffff:127.0.0.1",
    "fd00::1",
    "fe80::1",
  ])("blocks private or special address %s", (address) =>
    expect(publicAddress(address)).toBe(false),
  );
  it("pins the validated DNS address for the actual TLS request", async () => {
    expect(
      await fetchPublicJson(new URL("https://example.com/items"), {
        accept: "application/json",
      }),
    ).toEqual({ ok: true });
    expect(mocks.lookup).toHaveBeenCalledTimes(1);
    const opts = mocks.request.mock.calls[0]![1];
    const cb = vi.fn();
    opts.lookup("example.com", {}, cb);
    expect(cb).toHaveBeenCalledWith(null, "8.8.8.8", 4);
    expect(opts.family).toBe(4);
  });
  it("rejects a hostname if any resolved address is private", async () => {
    mocks.lookup.mockResolvedValue([
      { address: "8.8.8.8", family: 4 },
      { address: "127.0.0.1", family: 4 },
    ]);
    await expect(
      fetchPublicJson(new URL("https://example.com"), {}),
    ).rejects.toThrow("private");
    expect(mocks.request).not.toHaveBeenCalled();
  });
  it("refuses redirects rather than forwarding authentication to another URL", async () => {
    respond(302, "");
    await expect(
      fetchPublicJson(new URL("https://example.com"), {
        authorization: "secret",
      }),
    ).rejects.toThrow("redirect");
    expect(mocks.request).toHaveBeenCalledTimes(1);
  });
  it("bounds response bytes and rejects invalid JSON or failed HTTP responses", async () => {
    respond(200, "x".repeat(262145));
    await expect(
      fetchPublicJson(new URL("https://example.com"), {}),
    ).rejects.toThrow("256 KB");
    respond(200, "<xml/>");
    await expect(
      fetchPublicJson(new URL("https://example.com"), {}),
    ).rejects.toThrow("JSON");
    respond(503, "secret body");
    await expect(
      fetchPublicJson(new URL("https://example.com"), {}),
    ).rejects.toThrow("HTTP 503");
  });
  it("extracts records and deduplicates by the configured stable record ID", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      data: {
        items: [{ id: "1", text: "a" }, { id: "1", text: "b" }, { id: "2" }],
      },
    });
    const result = await pollRecords(
      { url: "https://example.com", key: "data.items", deduplicationKey: "id" },
      {},
      fetcher,
    );
    expect(result.map((item) => item.record)).toEqual([
      { id: "1", text: "b" },
      { id: "2" },
    ]);
    expect(recordIdentity({ id: 1, text: "a" }, "id")).toBe(
      recordIdentity({ id: 1, text: "changed" }, "id"),
    );
    expect(() => recordIdentity({ text: "missing" }, "id")).toThrow(
      "every record",
    );
  });
});
