import { beforeEach, describe, expect, it, vi } from "vitest";
const db = vi.hoisted(() => ({ appConnection: { findFirst: vi.fn() } }));
const token = vi.hoisted(() => vi.fn());
vi.mock("./index", () => ({ default: db }));
vi.mock("./connection-oauth", () => ({ getConnectionAccessToken: token }));
import { gmailAccessToken, gmailConnection } from "./gmail-connection";
beforeEach(() => {
  vi.clearAllMocks();
});
describe("Gmail account access", () => {
  it("rejects inaccessible accounts before attempting a token refresh", async () => {
    db.appConnection.findFirst.mockResolvedValue(null);
    await expect(gmailAccessToken(7, "id")).rejects.toThrow(
      "Choose an available Gmail account",
    );
    expect(token).not.toHaveBeenCalled();
    const where = db.appConnection.findFirst.mock.calls[0]![0].where;
    expect(where.connectorKey).toBe("gmail");
    expect(where.status).toEqual({ not: "REVOKED" });
    expect(where.OR).toEqual([
      { userId: 7 },
      { organization: { members: { some: { userId: 7 } } } },
    ]);
  });
  it("refreshes an accessible shared account as its owner, using the Gmail provider", async () => {
    db.appConnection.findFirst.mockResolvedValue({ id: "shared", userId: 2 });
    token.mockResolvedValue("access-token");
    expect(await gmailAccessToken(7, "shared")).toBe("access-token");
    expect(token).toHaveBeenCalledWith({
      connectionId: "shared",
      connectorKey: "gmail",
      userId: 2,
    });
  });
  it("does not query or refresh an absent account", async () => {
    await expect(gmailConnection(7, undefined)).rejects.toThrow();
    expect(db.appConnection.findFirst).not.toHaveBeenCalled();
    expect(token).not.toHaveBeenCalled();
  });
});
