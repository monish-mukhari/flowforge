import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import prisma from "@repo/db/client";
import { Prisma } from "@prisma/client";
import { parseCsv, stringifyCsv } from "@repo/connectors/csv";
import { executeDataStore } from "@repo/db/data-store";
import { authMiddleware } from "../../middleware";
import { asyncRoute, HttpError } from "../../errors";
import { ZapIdSchema } from "../../types";
import { findOwnedWorkflow } from "./access";

const mutation = z
  .object({
    namespace: z.string().regex(/^[\w-]{1,64}$/),
    key: z
      .string()
      .max(128)
      .refine(
        (value) =>
          !!value.trim() && ![...value].some((c) => c.charCodeAt(0) < 32),
      ),
    op: z.enum(["set", "delete"]),
    expiresAt: z
      .string()
      .datetime()
      .refine((v) => Date.parse(v) > Date.now(), "Choose a future expiry.")
      .nullable()
      .optional(),
    expected: z.string().datetime().nullable(),
    value: z.unknown().optional(),
  })
  .strict();
export function registerWorkflowStore(router: Router) {
  router.get(
    "/:zapId/store/csv",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { zapId } = ZapIdSchema.parse(req.params);
      const { userId } = await findOwnedWorkflow(req.userId!, zapId, "EDITOR");
      const q = z.string().max(128).default("").parse(req.query.q);
      const entries = await prisma.dataStoreEntry.findMany({
        where: {
          userId,
          workflowId: zapId,
          AND: [
            { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
          ],
          OR: [
            { namespace: { contains: q, mode: "insensitive" } },
            { key: { contains: q, mode: "insensitive" } },
          ],
        },
        orderBy: [{ namespace: "asc" }, { key: "asc" }],
        select: { namespace: true, key: true, value: true },
      });
      let text: string;
      try {
        text =
          stringifyCsv(
            entries.map((e) => ({
              namespace: JSON.stringify(e.namespace),
              key: JSON.stringify(e.key),
              value: JSON.stringify(e.value),
            })),
          ).text || "namespace,key,value";
      } catch {
        throw new HttpError(
          413,
          "EXPORT_LIMIT",
          "Narrow the search to export up to 64,000 characters.",
        );
      }
      res.set("Cache-Control", "no-store").json({ text });
    }),
  );
  router.post(
    "/:zapId/store/import",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { zapId } = ZapIdSchema.parse(req.params);
      const { userId } = await findOwnedWorkflow(req.userId!, zapId, "EDITOR");
      const { text } = z
        .object({ text: z.string().max(64000) })
        .strict()
        .parse(req.body);
      const parseRows = () =>
        parseCsv(text).items.map((row) => {
          if (Object.keys(row).length !== 3) throw new Error();
          const { namespace, key, value } = mutation.parse({
            op: "set",
            expected: null,
            namespace: JSON.parse(row.namespace!),
            key: JSON.parse(row.key!),
            value: JSON.parse(row.value!),
          });
          if (JSON.stringify({ found: true, value }).length > 64000)
            throw new Error();
          return {
            namespace,
            key,
            value:
              value === null
                ? Prisma.JsonNull
                : (value as Prisma.InputJsonValue),
            userId,
            workflowId: zapId,
          };
        });
      let rows: ReturnType<typeof parseRows>;
      try {
        rows = parseRows();
        if (!rows.length) throw new Error();
      } catch {
        throw new HttpError(
          400,
          "INVALID_CSV",
          "Use a FlowForge CSV with namespace, key and value as JSON cells.",
        );
      }
      await prisma.$transaction(async (tx) => {
        const owner = await tx.$queryRaw<
          { id: string }[]
        >`SELECT "id" FROM "Zap" WHERE "id"=${zapId} AND "user_id"=${userId} FOR UPDATE`;
        if (!owner.length)
          throw new HttpError(404, "WORKFLOW_NOT_FOUND", "Workflow not found.");
        await tx.dataStoreEntry.deleteMany({
          where: { userId, workflowId: zapId, expiresAt: { lte: new Date() } },
        });
        const count = await tx.dataStoreEntry.count({
          where: { userId, workflowId: zapId },
        });
        if (count + rows.length > 1000)
          throw new HttpError(
            409,
            "STORE_FULL",
            "Import would exceed the 1,000-key limit.",
          );
        const added = await tx.dataStoreEntry.createMany({
          data: rows,
          skipDuplicates: true,
        });
        if (added.count !== rows.length)
          throw new HttpError(
            409,
            "KEY_EXISTS",
            "Duplicate key found. No records were imported.",
          );
      });
      res.json({ count: rows.length });
    }),
  );
  router.get(
    "/:zapId/store",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { zapId } = ZapIdSchema.parse(req.params);
      const workflow = await findOwnedWorkflow(req.userId!, zapId, "EDITOR");
      const { q, page } = z
        .object({
          q: z.string().max(128).default(""),
          page: z.coerce.number().int().min(1).max(100).default(1),
        })
        .parse(req.query);
      const scope = {
        userId: workflow.userId,
        workflowId: zapId,
        AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }],
      };
      const where = {
        ...scope,
        OR: [
          { namespace: { contains: q, mode: "insensitive" as const } },
          { key: { contains: q, mode: "insensitive" as const } },
        ],
      };
      const [total, count, entries] = await prisma.$transaction([
        prisma.dataStoreEntry.count({ where: scope }),
        prisma.dataStoreEntry.count({ where }),
        prisma.dataStoreEntry.findMany({
          where,
          orderBy: [{ namespace: "asc" }, { key: "asc" }],
          select: {
            namespace: true,
            key: true,
            value: true,
            updatedAt: true,
            expiresAt: true,
          },
          take: 10,
          skip: (page - 1) * 10,
        }),
      ]);
      res.set("Cache-Control", "no-store").json({ total, count, entries });
    }),
  );
  router.post(
    "/:zapId/store",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { zapId } = ZapIdSchema.parse(req.params);
      const workflow = await findOwnedWorkflow(req.userId!, zapId, "EDITOR");
      const { op, namespace, key, value, expected, expiresAt } = mutation.parse(
        req.body,
      );
      if (
        op === "set" &&
        (value === undefined ||
          JSON.stringify({ found: true, value }).length > 64000)
      )
        throw new HttpError(
          400,
          "STORE_SIZE",
          "Enter a JSON value within 64,000 characters.",
        );
      if (op === "delete" && !expected)
        throw new HttpError(400, "STORE_MISSING", "Choose an existing record.");
      try {
        await executeDataStore(
          workflow.userId,
          zapId,
          randomUUID(),
          { op, namespace, key, value, expiresAt },
          prisma,
          expected,
        );
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === "Data Store entry changed."
        )
          throw new HttpError(
            409,
            "STORE_CHANGED",
            "This key already exists or changed. Refresh before editing.",
          );
        if (error instanceof Error && error.message.includes("1,000 keys"))
          throw new HttpError(409, "STORE_FULL", error.message);
        throw error;
      }
      res.json({ saved: true });
    }),
  );
}
