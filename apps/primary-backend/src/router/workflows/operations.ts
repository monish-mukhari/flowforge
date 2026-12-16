import type { Router } from "express";
import { z } from "zod";
import prisma from "@repo/db/client";
import { authMiddleware } from "../../middleware";
import { asyncRoute, HttpError } from "../../errors";
import { ZapIdSchema } from "../../types";
import { templateMetadata } from "../../workflow-template";
import type { Prisma } from "@prisma/client";

const policy = z
  .object({
    folder: z.string().trim().max(60).nullable(),
    tags: z.array(z.string().trim().min(1).max(32)).max(12),
    retentionDays: z.number().int().min(1).max(3650).nullable(),
    dailyLimit: z.number().int().min(1).max(100000).nullable(),
    manualRole: z.enum(["EDITOR", "ADMIN", "OWNER"]),
    notifyFailures: z.boolean(),
  })
  .strict();
const unavailable = () =>
  new HttpError(404, "NOT_FOUND", "Owned resource not found.");

function activity(userId: number) {
  return prisma.$queryRaw<{ day: string; total: number; failed: number }[]>`
 WITH days AS (SELECT generate_series(CURRENT_DATE-13,CURRENT_DATE,'1 day')::date AS day),
 counts AS (
 SELECT r.created_at::date AS day,count(*)::int AS total,count(*) FILTER (WHERE r.status IN ('FAILED','DEAD_LETTER'))::int AS failed
 FROM "ZapRun" r JOIN "Zap" z ON z.id=r.zap_id
 WHERE z.user_id=${userId} AND NOT r.is_test AND r.created_at>=CURRENT_DATE-13 GROUP BY 1
 )
 SELECT to_char(days.day,'YYYY-MM-DD') AS day,COALESCE(total,0) AS total,COALESCE(failed,0) AS failed
 FROM days LEFT JOIN counts USING(day) ORDER BY days.day`;
}
export function registerOperations(router: Router) {
  router.get(
    "/activity",
    authMiddleware,
    asyncRoute(async (req, res) => {
      res
        .set("Cache-Control", "no-store")
        .json({ trend: await activity(req.userId!) });
    }),
  );
  router.get(
    "/operations",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const [workflows, connections, templates, trend, stores] =
        await Promise.all([
          prisma.zap.findMany({
            where: { userId },
            orderBy: { name: "asc" },
            select: {
              id: true,
              name: true,
              status: true,
              folder: true,
              tags: true,
              dailyLimit: true,
              manualRole: true,
              retentionDays: true,
              notifyFailures: true,
              storeReaders: { select: { readerId: true, namespace: true } },
              actions: { select: { metadata: true } },
              trigger: { select: { metadata: true } },
              _count: { select: { zapRuns: true } },
            },
          }),
          prisma.appConnection.findMany({
            where: { userId },
            select: {
              id: true,
              name: true,
              connectorKey: true,
              status: true,
              expiresAt: true,
            },
          }),
          prisma.workflowTemplate.findMany({
            where: { userId },
            select: { id: true, name: true },
          }),
          activity(userId),
          prisma.dataStoreEntry.groupBy({
            by: ["workflowId", "namespace"],
            where: {
              userId,
              OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
            },
            _count: true,
          }),
        ]);
      res.set("Cache-Control", "no-store").json({
        trend,
        stores,
        templates,
        connections,
        workflows: workflows.map(({ trigger, actions, ...workflow }) => ({
          ...workflow,
          connectionIds: [
            ...new Set(
              [trigger, ...actions]
                .map(
                  (item) =>
                    (item?.metadata as { connectionId?: string } | null)
                      ?.connectionId,
                )
                .filter(Boolean),
            ),
          ],
        })),
      });
    }),
  );
  router.post(
    "/:zapId/policy",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { zapId: id } = ZapIdSchema.parse(req.params);
      const data = policy.parse(req.body);
      const changed = await prisma.zap.updateMany({
        where: { id, userId: req.userId! },
        data,
      });
      if (!changed.count) throw unavailable();
      res.json({ saved: true });
    }),
  );
  router.post(
    "/:zapId/store-grant",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { zapId: sourceId } = ZapIdSchema.parse(req.params);
      const { readerId, namespace, allow } = z
        .object({
          readerId: z.string().uuid(),
          namespace: z.string().regex(/^[\w-]{1,64}$/),
          allow: z.boolean(),
        })
        .parse(req.body);
      if (
        (await prisma.zap.count({
          where: { userId: req.userId!, id: { in: [sourceId, readerId] } },
        })) !== 2
      )
        throw unavailable();
      const grant = { sourceId, readerId, namespace };
      if (allow)
        await prisma.storeGrant.upsert({
          where: { sourceId_readerId_namespace: grant },
          create: grant,
          update: {},
        });
      else await prisma.storeGrant.deleteMany({ where: grant });
      res.json({ saved: true });
    }),
  );
  router.post(
    "/share-template",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { id, email } = z
        .object({
          id: z.string().uuid(),
          email: z.string().trim().email().toLowerCase(),
        })
        .parse(req.body);
      const userId = req.userId!;
      const template = await prisma.workflowTemplate.findFirst({
        where: { id, userId },
      });
      const recipient = await prisma.user.findFirst({
        where: {
          email,
          memberships: {
            some: { organization: { members: { some: { userId } } } },
          },
        },
        select: { id: true },
      });
      if (!template || !recipient || recipient.id === userId)
        throw unavailable();
      await prisma.workflowTemplate.create({
        data: {
          userId: recipient.id,
          name: template.name,
          description: template.description,
          definition: templateMetadata(
            template.definition,
          ) as Prisma.InputJsonValue,
        },
      });
      res.json({ saved: true });
    }),
  );
}
