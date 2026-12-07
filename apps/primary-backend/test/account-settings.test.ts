import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), update: vi.fn() },
  authSession: { updateMany: vi.fn() },
  passwordResetToken: { deleteMany: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("@repo/db/client", () => ({ default: db }));
vi.mock("../src/middleware", () => ({
  authMiddleware: (
    req: express.Request,
    _res: express.Response,
    next: () => void,
  ) => {
    req.userId = 7;
    req.sessionId = "current-session";
    next();
  },
}));
import { userRouter } from "../src/router/user";
import { errorHandler } from "../src/errors";
import { hashPassword, verifyPassword } from "../src/auth";
const app = express();
app.use(express.json());
app.use("/user", userRouter);
app.use(errorHandler);
const publicProfile = {
  name: "Updated Name",
  email: "review@example.invalid",
  emailVerifiedAt: null,
};
beforeEach(async () => {
  vi.resetAllMocks();
  db.user.findUnique.mockResolvedValue({
    id: 7,
    ...publicProfile,
    passwordHash: await hashPassword("old-secure-password"),
  });
  db.user.update.mockResolvedValue(publicProfile);
  db.authSession.updateMany.mockResolvedValue({ count: 2 });
  db.passwordResetToken.deleteMany.mockResolvedValue({ count: 1 });
  db.$transaction.mockImplementation((operations) => Promise.all(operations));
});

describe("account settings", () => {
  it("updates only the authenticated user's name and returns public profile fields", async () => {
    const response = await request(app)
      .patch("/user/profile")
      .send({ name: "  Updated Name  " });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ user: publicProfile });
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { name: "Updated Name" },
      select: { name: true, email: true, emailVerifiedAt: true },
    });
  });
  it("rejects blank or oversized names and attempts to change unexposed account fields", async () => {
    for (const payload of [
      { name: " " },
      { name: "A" },
      { name: "a".repeat(101) },
      { name: "Name", email: "other@example.invalid" },
      { name: "Name", id: 8 },
    ]) {
      expect(
        (await request(app).patch("/user/profile").send(payload)).status,
      ).toBe(400);
    }
    expect(db.user.update).not.toHaveBeenCalled();
  });
  it("requires the current password before writing a replacement", async () => {
    const response = await request(app)
      .post("/user/change-password")
      .send({
        currentPassword: "wrong-password",
        newPassword: "new-secure-password",
      });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("CURRENT_PASSWORD_INCORRECT");
    expect(db.user.update).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it("hashes the replacement, revokes other sessions and invalidates pending reset links atomically", async () => {
    const response = await request(app)
      .post("/user/change-password")
      .send({
        currentPassword: "old-secure-password",
        newPassword: "new-secure-password",
      });
    expect(response.status).toBe(200);
    const update = db.user.update.mock.calls[0]?.[0];
    expect(update.where).toEqual({ id: 7 });
    expect(update.data.passwordHash).toMatch(/^\$argon2id\$/);
    expect(
      await verifyPassword(update.data.passwordHash, "new-secure-password"),
    ).toBe(true);
    expect(
      await verifyPassword(update.data.passwordHash, "old-secure-password"),
    ).toBe(false);
    expect(db.authSession.updateMany).toHaveBeenCalledWith({
      where: { userId: 7, revokedAt: null, id: { not: "current-session" } },
      data: { revokedAt: expect.any(Date) },
    });
    expect(db.passwordResetToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: 7 },
    });
    expect(db.$transaction.mock.calls[0]?.[0]).toHaveLength(3);
    expect(JSON.stringify(response.body)).not.toContain("passwordHash");
  });
  it("rejects weak, reused, missing or excessively long password fields", async () => {
    for (const payload of [
      { currentPassword: "old-secure-password", newPassword: "short" },
      {
        currentPassword: "old-secure-password",
        newPassword: "old-secure-password",
      },
      { newPassword: "new-secure-password" },
      { currentPassword: "old-secure-password", newPassword: "a".repeat(129) },
    ]) {
      expect(
        (await request(app).post("/user/change-password").send(payload)).status,
      ).toBe(400);
    }
    expect(db.user.update).not.toHaveBeenCalled();
  });
});
