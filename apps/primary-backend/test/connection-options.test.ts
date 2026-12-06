import { afterEach, describe, expect, it, vi } from "vitest";
import {
  connectionOptions,
  connectionOptionsQuery,
} from "../src/connection-options";

afterEach(() => vi.unstubAllGlobals());
describe("account resource options", () => {
  it("lists only Slack channels the bot can post in and exposes pagination without tokens", async () => {
    const mock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          channels: [
            { id: "C1", name: "general", is_member: true },
            { id: "C2", name: "private", is_member: false },
          ],
          response_metadata: { next_cursor: "next-page" },
        }),
      ),
    );
    vi.stubGlobal("fetch", mock);
    expect(
      await connectionOptions("slack", "secret-token", {
        resource: "channels",
        cursor: "page",
      }),
    ).toEqual({
      options: [{ value: "C1", label: "#general" }],
      nextCursor: "next-page",
    });
    const url = mock.mock.calls[0]![0] as URL;
    expect(url.origin).toBe("https://slack.com");
    expect(url.searchParams.get("cursor")).toBe("page");
    expect(url.toString()).not.toContain("secret-token");
  });
  it("lists spreadsheet names using Drive metadata with a constrained query", async () => {
    const mock = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({
            files: [{ id: "sheet-1", name: "Orders" }],
            nextPageToken: "page-2",
          }),
        ),
      );
    vi.stubGlobal("fetch", mock);
    expect(
      await connectionOptions("google-sheets", "secret", {
        resource: "spreadsheets",
      }),
    ).toEqual({
      options: [{ value: "sheet-1", label: "Orders" }],
      nextCursor: "page-2",
    });
    expect((mock.mock.calls[0]![0] as URL).searchParams.get("q")).toContain(
      "trashed = false",
    );
  });
  it("escapes worksheet titles in A1 ranges", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({
              sheets: [{ properties: { title: "Ada's orders" } }],
            }),
          ),
        ),
    );
    expect(
      await connectionOptions("google-sheets", "secret", {
        resource: "worksheets",
        spreadsheetId: "abc",
      }),
    ).toEqual({
      options: [{ value: "'Ada''s orders'!A:Z", label: "Ada's orders" }],
      nextCursor: null,
    });
  });
  it("rejects provider/resource mismatches and arbitrary spreadsheet URLs", async () => {
    const mock = vi.fn();
    vi.stubGlobal("fetch", mock);
    await expect(
      connectionOptions("slack", "secret", { resource: "spreadsheets" }),
    ).rejects.toThrow("not supported");
    expect(
      connectionOptionsQuery.safeParse({
        resource: "worksheets",
        spreadsheetId: "https://internal/",
      }).success,
    ).toBe(false);
    expect(
      connectionOptionsQuery.safeParse({ resource: "worksheets" }).success,
    ).toBe(false);
    expect(mock).not.toHaveBeenCalled();
  });
  it.each([
    [200, { ok: false, error: "missing_scope" }, "grant access"],
    [401, {}, "Reconnect"],
    [429, {}, "busy"],
    [500, { error: "provider-secret-payload" }, "Could not load"],
  ])(
    "maps provider failure %s to a safe user-facing error",
    async (status, body, message) => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValue(new Response(JSON.stringify(body), { status })),
      );
      await expect(
        connectionOptions("slack", "secret", { resource: "channels" }),
      ).rejects.toThrow(message);
    },
  );
});
