import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { DataStoreCommand } from "@repo/connectors/host-types";
import prisma from "./index";

/** User scope and retry identity are supplied by the worker, never action metadata. */
export async function executeDataStore(
  userId: number,
  workflowId: string,
  idempotencyKey: string,
  command: DataStoreCommand,
  db: PrismaClient = prisma,
  expectedUpdatedAt?: string | null,
): Promise<Record<string, unknown>> {
  const { op, namespace, key } = command;
  if (
    !Number.isSafeInteger(userId) ||
    !workflowId ||
    !idempotencyKey ||
    !/^[\w-]{1,64}$/.test(namespace) ||
    !key.trim() ||
    key.length > 128 ||
    /[\x00-\x1f]/.test(key)
  )
    throw new Error("Invalid Data Store identity.");
  if (!["get", "set", "delete", "increment"].includes(op))
    throw new Error("Invalid Data Store operation.");
  const encoded = JSON.stringify(command.value);
  if (
    op === "set" &&
    (encoded === undefined ||
      JSON.stringify({ found: true, value: command.value }).length > 64000)
  )
    throw new Error("Stored JSON must be at most 64,000 characters.");
  if (op === "increment" && !Number.isFinite(command.amount))
    throw new Error("Counter amount must be finite.");
  const where = {
    userId_workflowId_namespace_key: { userId, workflowId, namespace, key },
  };
  if (op === "get") {
    if (command.sourceId) {
      const grant = await db.storeGrant.findFirst({
        where: {
          readerId: workflowId,
          sourceId: command.sourceId,
          namespace,
          source: { userId },
          reader: { userId },
        },
        select: { sourceId: true },
      });
      if (!grant) throw new Error("Shared store access is not granted.");
      where.userId_workflowId_namespace_key.workflowId = grant.sourceId;
    }
    const entry = await db.dataStoreEntry.findUnique({ where });
    if (entry?.expiresAt && entry.expiresAt <= new Date())
      return { found: false, value: null };
    return { found: Boolean(entry), value: entry?.value ?? null };
  }
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(command))
    .digest("hex");
  return db.$transaction(
    async (tx) => {
      // Serializes writes and quota checks for this workflow across all workers.
      const owner = await tx.$queryRaw<
        Array<{ id: string }>
      >`SELECT "id" FROM "Zap" WHERE "id" = ${workflowId} AND "user_id" = ${userId} FOR UPDATE`;
      if (!owner.length) throw new Error("Data Store owner not found.");
      const receiptWhere = {
        userId_workflowId_idempotencyKey: {
          userId,
          workflowId,
          idempotencyKey,
        },
      };
      const receipt = await tx.dataStoreWrite.findUnique({
        where: receiptWhere,
      });
      if (receipt) {
        if (receipt.fingerprint !== fingerprint)
          throw new Error("Data Store retry inputs changed.");
        return receipt.result as Record<string, unknown>;
      }
      await tx.dataStoreEntry.deleteMany({
        where: { userId, workflowId, expiresAt: { lte: new Date() } },
      });
      const entry = await tx.dataStoreEntry.findUnique({ where });
      if (
        expectedUpdatedAt !== undefined &&
        (entry?.updatedAt.toISOString() ?? null) !== expectedUpdatedAt
      )
        throw new Error("Data Store entry changed.");
      let result: Record<string, unknown>;
      if (op === "delete") {
        await tx.dataStoreEntry.deleteMany({
          where: { userId, workflowId, namespace, key },
        });
        result = { deleted: Boolean(entry) };
      } else {
        if (
          !entry &&
          (await tx.dataStoreEntry.count({ where: { userId, workflowId } })) >=
            1000
        )
          throw new Error(
            "Data Store supports up to 1,000 keys per workflow. Delete unused keys first.",
          );
        let value = command.value;
        if (op === "increment") {
          if (entry && typeof entry.value !== "number")
            throw new Error("Counter value must be a number.");
          value = (entry ? Number(entry.value) : 0) + command.amount!;
          if (!Number.isFinite(value))
            throw new Error("Counter result must be finite.");
        }
        const json =
          value === null ? Prisma.JsonNull : (value as Prisma.InputJsonValue);
        const expiresAt = command.ttlMinutes
          ? new Date(Date.now() + command.ttlMinutes * 60000)
          : command.expiresAt
            ? new Date(command.expiresAt)
            : op === "set"
              ? null
              : undefined;
        if (
          expiresAt &&
          (!Number.isFinite(expiresAt.getTime()) || expiresAt <= new Date())
        )
          throw new Error("Invalid expiry.");
        await tx.dataStoreEntry.upsert({
          where,
          create: {
            userId,
            workflowId,
            namespace,
            key,
            value: json,
            expiresAt,
          },
          update: { value: json, expiresAt },
        });
        result = { value };
      }
      await tx.dataStoreWrite.create({
        data: {
          userId,
          workflowId,
          idempotencyKey,
          fingerprint,
          result: result as Prisma.InputJsonValue,
        },
      });
      return result;
    },
    { maxWait: 10000, timeout: 15000 },
  );
}
