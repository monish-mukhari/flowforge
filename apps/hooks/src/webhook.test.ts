import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
const db = vi.hoisted(() => ({
  zapRunStep: { findFirst: vi.fn() },
  zap: { findFirst: vi.fn() },
  workflowVersion: { findUnique: vi.fn() },
  zapRun: { create: vi.fn(), findUnique: vi.fn() },
  triggerTestSession: { findFirst: vi.fn() },
  testTriggerCapture: {
    create: vi.fn(),
    deleteMany: vi.fn(),
    findMany: vi.fn(),
  },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
}));
vi.mock("@repo/db/client", () => ({ default: db }));
import { app } from "./index";
const id = "00000000-0000-4000-8000-000000000001",
  token = "00000000-0000-4000-8000-000000000002",
  session = "00000000-0000-4000-8000-000000000003";
const actions = [
  {
    availableActionId: "email",
    connectorVersion: 1,
    actionMetadata: { email: "test@example.invalid", body: "Hello" },
    sortingOrder: 0,
  },
];
beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((callback) => callback(db));
  db.zap.findFirst.mockResolvedValue({
    id,
    status: "PUBLISHED",
    publishedVersion: 1,
    webhookSecret: "secret",
    requireSignature: false,
    trigger: { triggerId: "webhook", metadata: { event: "catch_raw_hook" } },
  });
  db.workflowVersion.findUnique.mockResolvedValue({
    id: "version-1",
    definition: {
      trigger: {
        availableTriggerId: "webhook",
        triggerMetadata: { event: "catch_hook", childKey: "items" },
      },
      actions,
    },
  });
  db.zapRun.findUnique.mockResolvedValue(null);
  db.testTriggerCapture.findMany.mockResolvedValue([]);
  db.testTriggerCapture.create.mockResolvedValue({ id: "capture" });
  db.triggerTestSession.findFirst.mockResolvedValue({
    triggerId: "webhook",
    configuration: { event: "catch_raw_hook" },
  });
});
describe("real webhook request semantics", () => {
  it("authenticates signed GET query bytes rather than an empty body", async () => {
    db.zap.findFirst.mockResolvedValue({
      id,
      webhookSecret: "secret",
      requireSignature: true,
      trigger: { triggerId: "webhook", metadata: {} },
    });
    db.triggerTestSession.findFirst.mockResolvedValue({
      triggerId: "webhook",
      configuration: {},
    });
    const query = `session=${session}&order=123`;
    const emptySignature = `sha256=${createHmac("sha256", "secret").update("").digest("hex")}`;
    expect(
      (
        await request(app)
          .get(`/hooks/test/${id}/${token}?${query}`)
          .set("X-FlowForge-Signature", emptySignature)
      ).status,
    ).toBe(401);
    const signature = `sha256=${createHmac("sha256", "secret").update(query).digest("hex")}`;
    expect(
      (
        await request(app)
          .get(`/hooks/test/${id}/${token}?${query}`)
          .set("X-FlowForge-Signature", signature)
      ).status,
    ).toBe(202);
  });
  it("does not treat HEAD requests as GET trigger events", async () => {
    expect(
      (await request(app).head(`/hooks/catch/${id}/${token}`)).status,
    ).toBe(405);
    expect((await request(app).head(`/hooks/test/${id}/${token}`)).status).toBe(
      405,
    );
    expect(db.zapRun.create).not.toHaveBeenCalled();
    expect(db.testTriggerCapture.create).not.toHaveBeenCalled();
  });
  it("executes the published child-key definition rather than edited draft settings", async () => {
    const response = await request(app)
      .post(`/hooks/catch/${id}/${token}`)
      .send({ items: [{ id: 1 }, { id: 2 }] });
    expect(response.status).toBe(202);
    expect(response.body.recordCount).toBe(2);
    expect(
      db.zapRun.create.mock.calls.map((call) => call[0].data.metadata),
    ).toEqual([{ id: 1 }, { id: 2 }]);
    expect(
      db.zapRun.create.mock.calls[0]![0].data.zapRunOutbox.create.stage,
    ).toBe(0);
  });
  it("deduplicates the entire fanout request before creating any additional runs", async () => {
    db.zapRun.findUnique.mockResolvedValue({ id: "existing" });
    const response = await request(app)
      .post(`/hooks/catch/${id}/${token}`)
      .set("Idempotency-Key", "request-one")
      .send({ items: [{ id: 1 }, { id: 2 }, { id: 3 }] });
    expect(response.status).toBe(200);
    expect(response.body.duplicate).toBe(true);
    expect(db.zapRun.create).not.toHaveBeenCalled();
  });
  it("captures raw PUT requests in their session without starting actions", async () => {
    const response = await request(app)
      .put(`/hooks/test/${id}/${token}?session=${session}`)
      .set("Content-Type", "text/plain")
      .set("Authorization", "Bearer secret-value")
      .send("unparsed=body");
    expect(response.status).toBe(202);
    expect(db.testTriggerCapture.create.mock.calls[0]![0].data).toMatchObject({
      sessionId: session,
      payload: { rawBody: "unparsed=body", method: "PUT" },
    });
    expect(
      JSON.stringify(db.testTriggerCapture.create.mock.calls),
    ).not.toContain("secret-value");
    expect(db.zapRun.create).not.toHaveBeenCalled();
  });
  it("handles GET queries for parsed hook sessions", async () => {
    db.triggerTestSession.findFirst.mockResolvedValue({
      triggerId: "webhook",
      configuration: { event: "catch_hook" },
    });
    const response = await request(app).get(
      `/hooks/test/${id}/${token}?session=${session}&order=123`,
    );
    expect(response.status).toBe(202);
    // Session routing parameters are control data, never workflow payload fields.
    expect(
      db.testTriggerCapture.create.mock.calls[0]![0].data.payload.order,
    ).toBe("123");
    expect(
      db.testTriggerCapture.create.mock.calls[0]![0].data.payload,
    ).not.toHaveProperty("session");
  });
  it("rejects expired sessions and oversized bodies without a capture", async () => {
    db.triggerTestSession.findFirst.mockResolvedValue(null);
    expect(
      (
        await request(app)
          .post(`/hooks/test/${id}/${token}?session=${session}`)
          .send({})
      ).status,
    ).toBe(410);
    expect(
      (
        await request(app)
          .post(`/hooks/test/${id}/${token}`)
          .set("Content-Type", "text/plain")
          .send("x".repeat(262145))
      ).status,
    ).toBe(413);
    expect(db.testTriggerCapture.create).not.toHaveBeenCalled();
  });
  it("checks HMAC over the original raw bytes before processing", async () => {
    db.zap.findFirst.mockResolvedValue({
      id,
      status: "PUBLISHED",
      publishedVersion: 1,
      webhookSecret: "secret",
      requireSignature: true,
    });
    const payload = '{"items":[{"id":1}]}';
    expect(
      (
        await request(app)
          .post(`/hooks/catch/${id}/${token}`)
          .set("Content-Type", "application/json")
          .send(payload)
      ).status,
    ).toBe(401);
    const signature = `sha256=${createHmac("sha256", "secret").update(payload).digest("hex")}`;
    expect(
      (
        await request(app)
          .post(`/hooks/catch/${id}/${token}`)
          .set("Content-Type", "application/json")
          .set("X-FlowForge-Signature", signature)
          .send(payload)
      ).status,
    ).toBe(202);
  });
});

it("returns only the explicit response step output for a single webhook", async () => {
  db.workflowVersion.findUnique.mockResolvedValueOnce({
    id: "version-1",
    definition: {
      trigger: {
        availableTriggerId: "webhook",
        triggerMetadata: { event: "catch_hook" },
      },
      actions: [
        {
          availableActionId: "flow-control",
          actionMetadata: { event: "respond", payload: "{}" },
          sortingOrder: 0,
        },
      ],
    },
  });
  db.zapRunStep.findFirst.mockResolvedValueOnce({
    output: { value: { accepted: true } },
  });
  const response = await request(app)
    .post("/hooks/catch/" + id + "/" + token)
    .send({ name: "fixture" });
  expect(response.status).toBe(200);
  expect(response.body).toEqual({ accepted: true });
  expect(db.zapRunStep.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        status: "SUCCEEDED",
        actionType: "flow-control",
        zapRunId: expect.any(String),
      }),
    }),
  );
});
