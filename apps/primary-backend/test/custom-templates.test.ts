import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { templateDefinition, templateMetadata } from "../src/workflow-template";

const db = vi.hoisted(() => ({
  workflowTemplate: {
    create: vi.fn(),
    findMany: vi.fn(),
    findFirst: vi.fn(),
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
  },
  zap: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  trigger: { create: vi.fn() },
  availableTrigger: { findUnique: vi.fn() },
  availableAction: { findMany: vi.fn() },
  organizationMember: { findUnique: vi.fn() },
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
    next();
  },
}));
import { zapRouter } from "../src/router/zap";
import { templatesRouter } from "../src/router/templates";
import { errorHandler } from "../src/errors";
const app = express();
app.use(express.json());
app.use("/zap", zapRouter);
app.use("/templates", templatesRouter);
app.use(errorHandler);
const sourceId = "00000000-0000-4000-8000-000000000001";
const templateId = "00000000-0000-4000-8000-000000000002";
const draftId = "00000000-0000-4000-8000-000000000003";
const source = () => ({
  id: sourceId,
  userId: 7,
  organizationId: null,
  name: "Source",
  description: "Reusable steps",
  webhookSecret: "source-secret",
  trigger: {
    triggerId: "webhook",
    metadata: { connectionId: "private-account", event: "catch_hook" },
  },
  actions: [
    {
      actionId: "email",
      sortingOrder: 1,
      metadata: {
        connectionId: "smtp-account",
        email: "{customer.email}",
        body: "Hello",
      },
    },
    {
      actionId: "http",
      sortingOrder: 0,
      metadata: {
        method: "GET",
        url: "https://api.example.com/items",
        headers:
          '{"Authorization":"Bearer secret","Content-Type":"application/json"}',
      },
    },
  ],
});
const saved = () => ({
  id: templateId,
  userId: 7,
  name: "My template",
  description: "Reusable steps",
  definition: templateDefinition(source()),
});
beforeEach(() => {
  vi.resetAllMocks();
  db.zap.findUnique.mockResolvedValue(source());
  db.workflowTemplate.create.mockImplementation(async ({ data }) => ({
    id: templateId,
    ...data,
  }));
  db.workflowTemplate.findFirst.mockResolvedValue(saved());
  db.workflowTemplate.findMany.mockResolvedValue([saved()]);
  db.workflowTemplate.updateMany.mockResolvedValue({ count: 1 });
  db.workflowTemplate.deleteMany.mockResolvedValue({ count: 1 });
  db.availableTrigger.findUnique.mockResolvedValue({ id: "webhook" });
  db.availableAction.findMany.mockResolvedValue([
    { id: "http" },
    { id: "email" },
  ]);
  db.$transaction.mockImplementation(async (callback) => callback(db));
  db.zap.create.mockResolvedValue({ id: draftId });
  db.trigger.create.mockResolvedValue({ id: "new-trigger" });
  db.zap.update.mockImplementation(async ({ where }) => ({
    id: where.id,
    status: "DRAFT",
  }));
});

describe("custom template snapshots", () => {
  it("preserves disabled actions without copying private editor notes", () => {
    const original = source();
    const snapshot = templateDefinition({
      ...original,
      actions: original.actions.map((action) => ({
        ...action,
        editor: { disabled: true, note: "private note" },
      })),
    });
    expect(snapshot.actions[0]).toMatchObject({ disabled: true });
    expect(JSON.stringify(snapshot)).not.toContain("private note");
  });
  it("keeps step order and field mappings without copying connections or secrets", () => {
    const original = source();
    const snapshot = templateDefinition(original);
    expect(snapshot.actions.map((action) => action.id)).toEqual([
      "http",
      "email",
    ]);
    expect(snapshot.triggerMetadata).toEqual({ event: "catch_hook" });
    expect(snapshot.actions[0]?.metadata).toMatchObject({
      headers: '{"Content-Type":"application/json"}',
    });
    expect(snapshot.actions[1]?.metadata).toEqual({
      email: "{customer.email}",
      body: "Hello",
    });
    expect(JSON.stringify(snapshot)).not.toContain("Bearer secret");
    expect(original.trigger.metadata.connectionId).toBe("private-account");
    original.actions[1]!.metadata.url = "https://changed.example.com";
    expect(snapshot.actions[0]?.metadata).toMatchObject({
      url: "https://api.example.com/items",
    });
  });
  it("cleans nested credentials and URLs while preserving non-secret configuration and templates", () => {
    expect(
      templateMetadata({
        nested: [
          { password: "secret", connectionId: "id", value: "{step.result}" },
        ],
        maxOutputTokens: 512,
        url: "https://user:pass@api.example.com/items?api_key=secret&email={customer.email}",
        api_key: "secret",
      }),
    ).toEqual({
      nested: [{ value: "{step.result}" }],
      maxOutputTokens: 512,
      url: "https://api.example.com/items?email={customer.email}",
    });
  });
  it("requires a trigger and at least one action", () => {
    expect(() => templateDefinition({ ...source(), trigger: null })).toThrow(
      "Add a trigger",
    );
    expect(() => templateDefinition({ ...source(), actions: [] })).toThrow(
      "Add a trigger",
    );
  });
});

describe("private template API", () => {
  it("saves an independent private snapshot from an accessible workflow", async () => {
    const response = await request(app)
      .post(`/zap/${sourceId}/template`)
      .send({ name: "  My template  ", description: "Reusable steps" });
    expect(response.status).toBe(201);
    expect(db.workflowTemplate.create.mock.calls[0]?.[0].data).toMatchObject({
      userId: 7,
      name: "My template",
      definition: { trigger: "webhook" },
    });
    expect(
      response.body.template.definition.actions[1].metadata.connectionId,
    ).toBeUndefined();
  });
  it("denies inaccessible sources and rejects empty source workflows", async () => {
    db.zap.findUnique.mockResolvedValue({ ...source(), userId: 8 });
    expect(
      (
        await request(app)
          .post(`/zap/${sourceId}/template`)
          .send({ name: "Copy" })
      ).status,
    ).toBe(404);
    db.zap.findUnique.mockResolvedValue({ ...source(), actions: [] });
    expect(
      (
        await request(app)
          .post(`/zap/${sourceId}/template`)
          .send({ name: "Copy" })
      ).status,
    ).toBe(400);
    expect(db.workflowTemplate.create).not.toHaveBeenCalled();
  });
  it("lists and reads only the signed-in user's templates", async () => {
    expect((await request(app).get("/templates")).status).toBe(200);
    expect(db.workflowTemplate.findMany.mock.calls[0]?.[0].where).toEqual({
      userId: 7,
    });
    expect((await request(app).get(`/templates/${templateId}`)).status).toBe(
      200,
    );
    expect(db.workflowTemplate.findFirst).toHaveBeenCalledWith({
      where: { id: templateId, userId: 7 },
    });
    db.workflowTemplate.findFirst.mockResolvedValue(null);
    expect((await request(app).get(`/templates/${templateId}`)).status).toBe(
      404,
    );
    expect(
      (await request(app).post(`/templates/${templateId}/use`)).status,
    ).toBe(404);
    expect(db.zap.create).not.toHaveBeenCalled();
  });
  it("creates a fresh draft from the snapshot even after the source is deleted", async () => {
    db.zap.findUnique.mockResolvedValue(null);
    const response = await request(app).post(`/templates/${templateId}/use`);
    expect(response.status).toBe(201);
    expect(response.body).toEqual({ zapId: draftId });
    const data = db.zap.create.mock.calls[0]?.[0].data;
    expect(data).toMatchObject({
      userId: 7,
      status: "DRAFT",
      name: "My template",
      description: "Reusable steps",
    });
    expect(data.webhookSecret).not.toBe("source-secret");
    expect(data.webhookToken).toBeUndefined();
    expect(
      data.actions.create.map(
        (action: { actionId: string }) => action.actionId,
      ),
    ).toEqual(["http", "email"]);
    expect(JSON.stringify(data)).not.toContain("smtp-account");
    expect(db.zap.findUnique).not.toHaveBeenCalled();
  });
  it("rejects unavailable apps before creating a draft", async () => {
    db.availableAction.findMany.mockResolvedValue([]);
    expect(
      (await request(app).post(`/templates/${templateId}/use`)).status,
    ).toBe(409);
    expect(db.zap.create).not.toHaveBeenCalled();
  });
  it("scopes edits and deletes to the owner and rejects changes to the stored definition", async () => {
    expect(
      (
        await request(app)
          .patch(`/templates/${templateId}`)
          .send({ name: "Renamed", description: null })
      ).status,
    ).toBe(200);
    expect(db.workflowTemplate.updateMany.mock.calls[0]?.[0]).toEqual({
      where: { id: templateId, userId: 7 },
      data: { name: "Renamed", description: null },
    });
    expect(
      (
        await request(app)
          .patch(`/templates/${templateId}`)
          .send({ name: "Renamed", definition: {} })
      ).status,
    ).toBe(400);
    expect((await request(app).delete(`/templates/${templateId}`)).status).toBe(
      204,
    );
    expect(db.workflowTemplate.deleteMany).toHaveBeenCalledWith({
      where: { id: templateId, userId: 7 },
    });
    db.workflowTemplate.updateMany.mockResolvedValue({ count: 0 });
    db.workflowTemplate.deleteMany.mockResolvedValue({ count: 0 });
    expect(
      (
        await request(app)
          .patch(`/templates/${templateId}`)
          .send({ name: "Other user's template" })
      ).status,
    ).toBe(404);
    expect((await request(app).delete(`/templates/${templateId}`)).status).toBe(
      404,
    );
  });
});
