import { TOTP } from "otpauth";
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import request from "supertest";
import { it, expect } from "vitest";
import prisma from "@repo/db/client";
import { app } from "../src/index";
import { config } from "../src/config";
async function identity() {
  const user = await prisma.user.create({
    data: {
      name: "Workflow builder integration",
      email: `builder-${randomUUID()}@example.invalid`,
      passwordHash: "integration-only-not-a-password",
    },
  });
  const session = await prisma.authSession.create({
    data: {
      userId: user.id,
      refreshTokenHash: randomUUID(),
      expiresAt: new Date(Date.now() + 3600_000),
    },
  });
  return {
    id: user.id,
    token: jwt.sign(
      { sub: String(user.id), sid: session.id, type: "access" },
      config.JWT_PASSWORD,
      {
        algorithm: "HS256",
        issuer: "flowforge",
        audience: "flowforge-api",
        expiresIn: "1h",
      },
    ),
  };
}

it.skipIf(process.env.FLOW_DB_TESTS !== "true")(
  "authorizes manual execution and resumes only the failed suffix",
  async () => {
    const owner = await identity(),
      other = await identity();
    try {
      const actions = [
        "text-tools",
        "flow-control",
        "text-tools",
        "text-tools",
      ].map((availableActionId, sortingOrder) => ({
        availableActionId,
        sortingOrder,
        connectorVersion: 1,
        actionMetadata: { event: "trim", text: "test" },
      }));
      const zap = await prisma.zap.create({
        data: {
          userId: owner.id,
          triggerId: "webhook",
          status: "PUBLISHED",
          publishedVersion: 1,
          versions: { create: { version: 1, definition: { actions } } },
        },
      });
      const post = (token: string, path: string, data: object) =>
        request(app)
          .post("/api/v1/zap/" + zap.id + "/runs/" + path)
          .set("Authorization", "Bearer " + token)
          .send(data);
      const store = "/api/v1/zap/" + zap.id + "/store";
      const change = (data: object) =>
        request(app)
          .post(store)
          .set("Authorization", "Bearer " + owner.token)
          .send(data);
      const entry = {
        namespace: "orders",
        key: "pending",
        op: "set",
        expected: null,
        value: { count: 2 },
      };
      await request(app)
        .get(store)
        .set("Authorization", "Bearer " + other.token)
        .expect(404);
      await request(app)
        .post(store)
        .set("Authorization", "Bearer " + other.token)
        .send(entry)
        .expect(404);
      await change(entry).expect(200);
      await change(entry).expect(409);
      const { body: records } = await request(app)
        .get(store + "?q=pend")
        .set("Authorization", "Bearer " + owner.token)
        .expect(200);
      expect(records.entries[0].value).toEqual(entry.value);
      const csv = await request(app)
        .get(store + "/csv")
        .set("Authorization", "Bearer " + owner.token)
        .expect(200);
      const importRows = (text: string) =>
        request(app)
          .post(store + "/import")
          .set("Authorization", "Bearer " + owner.token)
          .send({ text });
      const row = csv.body.text.split("\n")[1];
      await importRows(
        csv.body.text + "\r\n" + row.replace("pending", "other"),
      ).expect(409);
      expect(
        await prisma.dataStoreEntry.count({ where: { workflowId: zap.id } }),
      ).toBe(1);
      await change({
        ...entry,
        op: "delete",
        expected: records.entries[0].updatedAt,
      }).expect(200);
      await importRows(csv.body.text).expect(200);
      expect(
        (
          await prisma.dataStoreEntry.findFirstOrThrow({
            where: { workflowId: zap.id },
          })
        ).value,
      ).toEqual(entry.value);
      const payload = { version: 1, metadata: { name: "test" } };
      await post(other.token, "manual", payload).expect(404);
      await post(owner.token, "manual", { ...payload, version: 2 }).expect(409);
      const {
        body: { run },
      } = await post(owner.token, "manual", payload).expect(202);
      await prisma.zapRun.update({
        where: { id: run.id },
        data: { status: "DEAD_LETTER" },
      });
      for (const [index, status] of (
        ["SUCCEEDED", "SKIPPED", "DEAD_LETTER", "PENDING"] as const
      ).entries()) {
        await prisma.zapRunStep.update({
          where: { id: run.steps[index].id },
          data: {
            status,
            ...(index === 0 ? { output: { value: "preserved" } } : {}),
          },
        });
      }
      const path = run.id + "/replay";
      await post(owner.token, path, {
        mode: "from",
        stepId: run.steps[1].id,
      }).expect(409);
      const selected = await post(owner.token, path, {
        mode: "from",
        stepId: run.steps[2].id,
      }).expect(202);
      expect(selected.body.run.steps[0].output).toEqual({ value: "preserved" });
      const policy = {
        dailyLimit: 5,
        manualRole: "OWNER",
        notifyFailures: false,
        retentionDays: 7,
        folder: "Intake",
        tags: ["sales"],
      };
      const policyUrl = "/api/v1/zap/" + zap.id + "/policy";
      await request(app)
        .post(policyUrl)
        .set("Authorization", "Bearer " + other.token)
        .send(policy)
        .expect(404);
      await request(app)
        .post(policyUrl)
        .set("Authorization", "Bearer " + owner.token)
        .send(policy)
        .expect(200);
      const overview = await request(app)
        .get("/api/v1/zap/operations")
        .set("Authorization", "Bearer " + owner.token)
        .expect(200);
      expect(overview.body.workflows[0]).toMatchObject(policy);
      expect(overview.body.workflows[0]).not.toHaveProperty("webhookSecret");
      expect(overview.body.stores[0]._count).toBe(1);
      await post(other.token, path, { mode: "resume" }).expect(404);
      const {
        body: { run: resume },
      } = await post(owner.token, path, { mode: "resume" }).expect(202);
      expect(resume.steps.map((s: { status: string }) => s.status)).toEqual([
        "SUCCEEDED",
        "SKIPPED",
        "PENDING",
        "PENDING",
      ]);
      expect(resume.steps[0].output).toEqual({ value: "preserved" });
      expect(
        await prisma.zapRunOutbox.findUnique({
          where: { zapRunId: resume.id },
        }),
      ).toMatchObject({ stage: 2 });
      const {
        body: { run: full },
      } = await post(owner.token, path, {}).expect(202);
      expect(
        full.steps.every((s: { status: string }) => s.status === "PENDING"),
      ).toBe(true);
      const control = full.id + "/control";
      await post(other.token, control, { action: "cancel" }).expect(404);
      await prisma.zapRunOutbox.deleteMany({ where: { zapRunId: full.id } });
      await prisma.zapRunStep.update({
        where: { id: full.steps[0].id },
        data: {
          status: "SUCCEEDED",
          actionType: "flow-control",
          input: { event: "approval" },
          output: { message: "test" },
        },
      });
      await prisma.zapRun.update({
        where: { id: full.id },
        data: { status: "WAITING_APPROVAL" },
      });
      await post(owner.token, control, {
        action: "approve",
        stepId: randomUUID(),
      }).expect(409);
      const approval = { action: "approve", stepId: full.steps[0].id };
      await post(owner.token, control, approval).expect(200);
      await post(owner.token, control, approval).expect(409);
      await post(owner.token, control, { action: "cancel" }).expect(200);
      expect(
        await prisma.zapRunOutbox.count({ where: { zapRunId: full.id } }),
      ).toBe(0);
      expect(
        await prisma.zapRun.findUnique({ where: { id: full.id } }),
      ).toMatchObject({ status: "CANCELLED" });
    } finally {
      await prisma.user.deleteMany({
        where: { id: { in: [owner.id, other.id] } },
      });
    }
  },
  20000,
);

it.skipIf(process.env.FLOW_DB_TESTS !== "true")(
  "enrolls an authenticator, rejects reuse and limits a revocable key to read access",
  async () => {
    const owner = await identity();
    try {
      const password = "integration-only-not-a-password";
      const auth = "Bearer " + owner.token;
      const update = (action: string, fields: object = {}) =>
        request(app)
          .post("/api/v1/user/security")
          .set("Authorization", auth)
          .send({ action, password, ...fields });
      const created = await update("key", { name: "read test" }).expect(200);
      const bearer = "Bearer " + created.body.key;
      await request(app)
        .get("/api/v1/public/workflows")
        .set("Authorization", bearer)
        .expect(200);
      await request(app)
        .get("/api/v1/zap/operations")
        .set("Authorization", bearer)
        .expect(401);
      const security = await request(app)
        .get("/api/v1/user/security")
        .set("Authorization", auth)
        .expect(200);
      expect(JSON.stringify(security.body)).not.toContain(created.body.key);
      await request(app)
        .post("/api/v1/user/security/revoke")
        .set("Authorization", auth)
        .send({ kind: "key", id: security.body.keys[0].id })
        .expect(200);
      await request(app)
        .get("/api/v1/public/workflows")
        .set("Authorization", bearer)
        .expect(401);
      const setup = await update("begin").expect(200);
      const otp = new TOTP({ secret: setup.body.secret }).generate();
      await update("enable", { otp }).expect(200);
      await update("disable", { otp }).expect(403);
      await update("key", { name: "missing code" }).expect(403);
    } finally {
      await prisma.user.delete({ where: { id: owner.id } });
    }
  },
);
