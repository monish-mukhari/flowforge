import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  zap: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    update: vi.fn(),
    create: vi.fn(),
  },
  trigger: { create: vi.fn(), findUniqueOrThrow: vi.fn() },
  availableTrigger: { findUnique: vi.fn() },
  availableAction: { findMany: vi.fn() },
  $transaction: vi.fn(),
  workflowFavorite: { upsert: vi.fn(), deleteMany: vi.fn() },
  organizationMember: { findUnique: vi.fn(), findMany: vi.fn() },
}));
vi.mock("@repo/db/client", () => ({ default: db }));
vi.mock("../src/middleware", () => ({
  authMiddleware: (
    req: express.Request,
    _res: express.Response,
    next: () => void,
  ) => {
    req.userId = 7;
    next();
  },
}));
import { zapRouter } from "../src/router/zap";
import { errorHandler } from "../src/errors";
const app = express();
app.use(express.json());
app.use("/zap", zapRouter);
app.use(errorHandler);
const id = "00000000-0000-4000-8000-000000000001";
const draft = {
  id,
  userId: 7,
  name: "Incomplete draft",
  description: null,
  status: "DRAFT",
  trigger: null,
  actions: [],
  organizationId: null,
};
beforeEach(() => {
  vi.resetAllMocks();
  db.zap.findUnique.mockResolvedValue(draft);
  db.zap.update.mockResolvedValue({ ...draft, name: "Renamed draft" });
  db.organizationMember.findMany.mockResolvedValue([]);
});

describe("workflow list actions", () => {
  it.each(["VIEWER", "EDITOR", "ADMIN"])(
    "checks %s access once before returning a shared workflow",
    async (role) => {
      db.zap.findUnique.mockResolvedValue({
        ...draft,
        userId: 8,
        organizationId: id,
        webhookSecret: "fixture",
      });
      db.organizationMember.findUnique.mockResolvedValue({ role });
      const response = await request(app).get(`/zap/${id}`);
      expect(response.status).toBe(200);
      expect(response.body.zap).toMatchObject({
        accessRole: role,
        webhookSecret: role === "ADMIN" ? "fixture" : "",
      });
      expect(db.organizationMember.findUnique).toHaveBeenCalledTimes(1);
    },
  );
  it("imports a new draft owned by the signed-in user", async () => {
    db.availableTrigger.findUnique.mockResolvedValue({ id: "webhook" });
    db.availableAction.findMany.mockResolvedValue([{ id: "email" }]);
    db.$transaction.mockImplementation(async (callback) => callback(db));
    db.zap.create.mockResolvedValue({ id });
    db.trigger.findUniqueOrThrow.mockResolvedValue({ id: "trigger-record" });
    const response = await request(app)
      .post("/zap/import")
      .send({
        version: 1,
        workflow: {
          name: "Imported workflow",
          status: "PUBLISHED",
          userId: 99,
          trigger: { id: "webhook", metadata: {} },
          actions: [
            {
              id: "email",
              metadata: { email: "{customer.email}", body: "Hello" },
            },
          ],
        },
      });
    expect(response.status).toBe(201);
    expect(db.zap.create.mock.calls[0]?.[0].data).toMatchObject({
      userId: 7,
      name: "Imported workflow",
      status: "DRAFT",
    });
    expect(db.trigger.create.mock.calls[0]?.[0].data).toMatchObject({
      zapId: id,
      triggerId: "webhook",
    });
  });
  it("rejects unsupported export versions and incomplete import files before writing", async () => {
    for (const payload of [
      {
        version: 2,
        workflow: {
          name: "Future",
          trigger: { id: "webhook" },
          actions: [{ id: "email" }],
        },
      },
      {
        version: 1,
        workflow: { name: "Broken", trigger: { id: "webhook" }, actions: [] },
      },
    ]) {
      expect(
        (await request(app).post("/zap/import").send(payload)).status,
      ).toBe(400);
    }
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it("stores a favorite for the signed-in user without changing the workflow", async () => {
    const response = await request(app)
      .put(`/zap/${id}/favorite`)
      .send({ favorite: true });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ isFavorite: true });
    expect(db.workflowFavorite.upsert).toHaveBeenCalledWith({
      where: { userId_zapId: { userId: 7, zapId: id } },
      create: { userId: 7, zapId: id },
      update: {},
    });
    expect(db.zap.update).not.toHaveBeenCalled();
  });
  it("removes only the current user's favorite and is idempotent", async () => {
    for (let i = 0; i < 2; i++)
      expect(
        (
          await request(app)
            .put(`/zap/${id}/favorite`)
            .send({ favorite: false })
        ).status,
      ).toBe(200);
    expect(db.workflowFavorite.deleteMany).toHaveBeenCalledWith({
      where: { userId: 7, zapId: id },
    });
  });
  it("rejects inaccessible favorites and non-boolean inputs", async () => {
    db.zap.findUnique.mockResolvedValue({ ...draft, userId: 8 });
    expect(
      (await request(app).put(`/zap/${id}/favorite`).send({ favorite: true }))
        .status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .put(`/zap/${id}/favorite`)
          .send({ favorite: "false" })
      ).status,
    ).toBe(400);
    expect(db.workflowFavorite.upsert).not.toHaveBeenCalled();
  });
  it("allows viewers to favorite shared workflows but prevents renaming", async () => {
    db.zap.findUnique.mockResolvedValue({
      ...draft,
      userId: 8,
      organizationId: id,
    });
    db.organizationMember.findUnique.mockResolvedValue({ role: "VIEWER" });
    expect(
      (await request(app).put(`/zap/${id}/favorite`).send({ favorite: true }))
        .status,
    ).toBe(200);
    expect(
      (await request(app).patch(`/zap/${id}`).send({ name: "Renamed" })).status,
    ).toBe(403);
    expect(db.zap.update).not.toHaveBeenCalled();
  });
  it("filters favorites by the signed-in user and reports the favorite flag", async () => {
    db.zap.findMany.mockResolvedValue([
      { ...draft, favorites: [{ userId: 7 }] },
    ]);
    db.zap.count.mockResolvedValue(1);
    const response = await request(app).get("/zap?favorite=true");
    expect(response.status).toBe(200);
    expect(db.zap.findMany.mock.calls[0]?.[0].where.favorites).toEqual({
      some: { userId: 7 },
    });
    expect(db.zap.findMany.mock.calls[0]?.[0].include.favorites.where).toEqual({
      userId: 7,
    });
    expect(response.body.zaps[0]).toMatchObject({
      isFavorite: true,
      activation: { ready: false },
    });
    expect(response.body.zaps[0].favorites).toBeUndefined();
  });
  it("renames incomplete drafts without requiring trigger or action configuration", async () => {
    const response = await request(app)
      .patch(`/zap/${id}`)
      .send({ name: "  Renamed draft  " });
    expect(response.status).toBe(200);
    expect(db.zap.update.mock.calls[0]?.[0].data).toEqual({
      name: "Renamed draft",
    });
    expect(
      (await request(app).patch(`/zap/${id}`).send({ name: "   " })).status,
    ).toBe(400);
  });
});
