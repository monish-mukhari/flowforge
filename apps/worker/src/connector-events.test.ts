import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const db = vi.hoisted(() => ({ appConnection: { findFirst: vi.fn() } }));
const accessToken = vi.hoisted(() => vi.fn());
vi.mock("@repo/db/client", () => ({ default: db }));
vi.mock("@repo/db/connection-oauth", () => ({
  getConnectionAccessToken: accessToken,
  isRevokedOAuthError: vi.fn(),
}));
import { executeConnectorAction } from "./connector-executors";
const connectionId = "00000000-0000-4000-8000-000000000001";
beforeEach(() => {
  vi.clearAllMocks();
  accessToken.mockResolvedValue("fixture-token");
});
afterEach(() => vi.unstubAllGlobals());
describe("connector event preflight", () => {
  it("enforces Drive upload permissions before resolving credentials", async () => {
    db.appConnection.findFirst.mockResolvedValue({
      id: connectionId,
      userId: 7,
      scopes: ["https://www.googleapis.com/auth/drive.readonly"],
    });
    await expect(
      executeConnectorAction({
        actionType: "google-drive",
        connectorVersion: 1,
        actionMetadata: {
          event: "upload_file",
          connectionId,
          name: "a.txt",
          encoding: "utf8",
        },
        runMetadata: {},
        userId: 7,
        idempotencyKey: "fixture",
      }),
    ).rejects.toThrow("CONNECTION_PERMISSIONS_REQUIRED");
    expect(accessToken).not.toHaveBeenCalled();
  });

  it("rejects inaccessible accounts before requesting a token or calling the app", async () => {
    db.appConnection.findFirst.mockResolvedValue(null);
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    await expect(
      executeConnectorAction({
        actionType: "gmail",
        connectorVersion: 1,
        actionMetadata: {
          event: "add_label",
          connectionId,
          messageId: "mail1",
          labelIds: "INBOX",
        },
        runMetadata: {},
        userId: 7,
        idempotencyKey: "key",
      }),
    ).rejects.toThrow("connection not found");
    expect(accessToken).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("blocks Gmail mutations on a read-only connection before calling the provider", async () => {
    db.appConnection.findFirst.mockResolvedValue({
      id: connectionId,
      userId: 7,
      scopes: ["https://www.googleapis.com/auth/gmail.readonly"],
    });
    await expect(
      executeConnectorAction({
        actionType: "gmail",
        connectorVersion: 1,
        actionMetadata: {
          event: "add_label",
          connectionId,
          messageId: "mail1",
          labelIds: "INBOX",
        },
        runMetadata: {},
        userId: 7,
        idempotencyKey: "key",
      }),
    ).rejects.toThrow("CONNECTION_PERMISSIONS_REQUIRED");
    expect(accessToken).not.toHaveBeenCalled();
  });
  it("renders JSON cell templates without breaking quotes and line breaks", async () => {
    db.appConnection.findFirst.mockResolvedValue({
      id: connectionId,
      userId: 2,
      scopes: ["https://www.googleapis.com/auth/spreadsheets"],
    });
    const fetcher = vi.fn(async (input: URL, init: RequestInit) =>
      init.method === "GET"
        ? Response.json({
            spreadsheetId: "sheet1",
            sheets: [{ properties: { sheetId: 7, title: "Orders" } }],
          })
        : Response.json({ updates: { updatedRows: 1 } }),
    );
    vi.stubGlobal("fetch", fetcher);
    const text = 'A "quoted" name\nwith a second line';
    await executeConnectorAction({
      actionType: "google-sheets",
      connectorVersion: 1,
      actionMetadata: {
        event: "append_row",
        connectionId,
        spreadsheetId: "sheet1",
        sheetId: "7",
        values: '["{customer.name}"]',
      },
      runMetadata: { customer: { name: text } },
      userId: 7,
      idempotencyKey: "key",
    });
    const write = fetcher.mock.calls.find(
      ([, init]) => init.method === "POST",
    )!;
    expect(JSON.parse(String(write[1].body)).values).toEqual([[text]]);
    expect(accessToken).toHaveBeenCalledWith({
      connectionId,
      userId: 2,
      connectorKey: "google-sheets",
    });
  });
});
