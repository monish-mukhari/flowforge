import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { executeDataStore } from "./data-store";
import type { DataStoreCommand } from "@repo/connectors/host-types";

const db = new PrismaClient();
let userId: number, workflowId: string, otherWorkflowId: string;
const command = (
  op: DataStoreCommand["op"],
  extra: Partial<DataStoreCommand> = {},
): DataStoreCommand => ({ op, namespace: "test", key: "key", ...extra });
const execute = (
  input: DataStoreCommand,
  identity = randomUUID(),
  owner = userId,
  workflow = workflowId,
) => executeDataStore(owner, workflow, identity, input, db);
describe.skipIf(process.env.DATA_STORE_DB_TESTS !== "true")(
  "Data Store against PostgreSQL",
  () => {
    beforeEach(async () => {
      const user = await db.user.create({
        data: {
          name: "Store fixture",
          email: `store-${randomUUID()}@example.invalid`,
          passwordHash: "not-a-login-password",
        },
      });
      userId = user.id;
      workflowId = (
        await db.zap.create({ data: { userId, triggerId: "webhook" } })
      ).id;
      otherWorkflowId = (
        await db.zap.create({ data: { userId, triggerId: "webhook" } })
      ).id;
    });
    afterEach(async () => {
      if (userId) await db.user.delete({ where: { id: userId } });
    });
    afterAll(() => db.$disconnect());
    it("expires values, enforces explicit sharing and denies reads after revocation", async () => {
      await execute(command("set", { value: 5, ttlMinutes: 10 }));
      const grant = {
        readerId: otherWorkflowId,
        sourceId: workflowId,
        namespace: "test",
      };
      const shared = () =>
        execute(
          command("get", { sourceId: workflowId }),
          randomUUID(),
          userId,
          otherWorkflowId,
        );
      await expect(shared()).rejects.toThrow("not granted");
      await db.storeGrant.create({ data: grant });
      expect(await shared()).toEqual({ found: true, value: 5 });
      await db.dataStoreEntry.updateMany({
        where: { workflowId },
        data: { expiresAt: new Date(0) },
      });
      expect(await shared()).toEqual({ found: false, value: null });
      expect(await execute(command("increment", { amount: 2 }))).toEqual({
        value: 2,
      });
      await db.storeGrant.deleteMany({ where: grant });
      await expect(shared()).rejects.toThrow("not granted");
    });
    it("persists typed JSON and isolates owners, workflows and namespaces", async () => {
      await execute(
        command("set", { value: { active: false, count: 0, nested: [null] } }),
      );
      expect(await execute(command("get"))).toEqual({
        found: true,
        value: { active: false, count: 0, nested: [null] },
      });
      expect(
        await execute(command("get"), randomUUID(), userId, otherWorkflowId),
      ).toEqual({ found: false, value: null });
      expect(await execute(command("get", { namespace: "other" }))).toEqual({
        found: false,
        value: null,
      });
      expect(
        await execute(command("get"), randomUUID(), userId + 100000),
      ).toEqual({ found: false, value: null });
      await execute(command("set", { value: null }));
      expect(await execute(command("get"))).toEqual({
        found: true,
        value: null,
      });
    });
    it("serializes concurrent counters and returns a single result for duplicate retries", async () => {
      const idempotency = randomUUID();
      const duplicates = await Promise.all(
        Array.from({ length: 6 }, () =>
          execute(command("increment", { amount: 1 }), idempotency),
        ),
      );
      expect(duplicates).toEqual(Array(6).fill({ value: 1 }));
      await Promise.all(
        Array.from({ length: 6 }, () =>
          execute(command("increment", { amount: 1 })),
        ),
      );
      expect(await execute(command("get"))).toEqual({ found: true, value: 7 });
      await expect(
        execute(command("increment", { amount: 2 }), idempotency),
      ).rejects.toThrow("retry inputs changed");
    });
    it("retries old writes without overwriting newer values and deletes once", async () => {
      const write = randomUUID(),
        deletion = randomUUID();
      await execute(command("set", { value: 1 }), write);
      await execute(command("set", { value: 2 }));
      expect(await execute(command("set", { value: 1 }), write)).toEqual({
        value: 1,
      });
      expect(await execute(command("get"))).toEqual({ found: true, value: 2 });
      expect(await execute(command("delete"), deletion)).toEqual({
        deleted: true,
      });
      expect(await execute(command("delete"), deletion)).toEqual({
        deleted: true,
      });
      expect(await execute(command("get"))).toEqual({
        found: false,
        value: null,
      });
    });
    it("enforces key quotas and rolls back failed counters without a retry receipt", async () => {
      await db.dataStoreEntry.createMany({
        data: Array.from({ length: 1000 }, (_, i) => ({
          userId,
          workflowId,
          namespace: "test",
          key: String(i),
          value: 0,
        })),
      });
      const idempotency = randomUUID();
      await expect(
        execute(command("set", { value: 1 }), idempotency),
      ).rejects.toThrow("1,000");
      expect(
        await db.dataStoreWrite.count({
          where: { userId, idempotencyKey: idempotency },
        }),
      ).toBe(0);
      await execute(command("set", { key: "0", value: "text" }));
      await expect(
        execute(command("increment", { key: "0", amount: 1 })),
      ).rejects.toThrow("must be a number");
      expect(await execute(command("get", { key: "0" }))).toEqual({
        found: true,
        value: "text",
      });
      await execute(command("delete", { key: "0" }));
      await execute(command("set", { value: 1 }), idempotency);
    });
    it("cleans up stores and receipts when their workflow is deleted", async () => {
      await execute(command("set", { value: true }));
      await db.zap.delete({ where: { id: workflowId } });
      expect(await db.dataStoreEntry.count({ where: { workflowId } })).toBe(0);
      expect(await db.dataStoreWrite.count({ where: { workflowId } })).toBe(0);
    });
  },
);
