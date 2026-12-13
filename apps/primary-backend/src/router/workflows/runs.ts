import { Router } from "express";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import prisma from "@repo/db/client";
import { z } from "zod";
import { asyncRoute, HttpError } from "../../errors";
import { authMiddleware } from "../../middleware";
import { ZapIdSchema } from "../../types";
import { redactRun } from "../../run-redaction";
import { calculateRunMetrics } from "../../run-metrics";
import { findOwnedWorkflow } from "./access";

const runListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(10),
    status: z
      .enum(["QUEUED", "RUNNING", "SUCCEEDED", "FAILED", "DEAD_LETTER"])
      .optional(),
    workflowId: z.string().uuid().optional(),
    search: z.string().trim().max(120).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    sort: z.enum(["newest", "oldest"]).default("newest"),
  })
  .refine(({ from, to }) => !from || !to || from <= to, {
    message: "The start date must be before the end date",
    path: ["from"],
  });
const runParamsSchema = ZapIdSchema.extend({ runId: z.string().uuid() });
const notificationParamsSchema = z.object({
  notificationId: z.string().uuid(),
});
const notificationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
  unreadOnly: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .default("false"),
});
const replaySnapshotSchema = z.object({
  actions: z.array(
    z.object({
      availableActionId: z.string(),
      connectorVersion: z.number().int().min(1).default(1),
      actionMetadata: z.record(z.string(), z.unknown()),
      sortingOrder: z.number().int().min(0),
    }),
  ),
});

type RunListQuery = z.infer<typeof runListQuerySchema>;

function runDateFilter(query: RunListQuery): Prisma.DateTimeFilter | undefined {
  if (!query.from && !query.to) return undefined;
  return {
    ...(query.from ? { gte: query.from } : {}),
    ...(query.to ? { lte: query.to } : {}),
  };
}

function ownedRunWhere(
  userId: number,
  query: RunListQuery,
): Prisma.ZapRunWhereInput {
  const createdAt = runDateFilter(query);
  return {
    isTest: false,
    zap: {
      OR: [{ userId }, { organization: { members: { some: { userId } } } }],
      ...(query.workflowId ? { id: query.workflowId } : {}),
    },
    ...(query.status ? { status: query.status } : {}),
    ...(createdAt ? { createdAt } : {}),
    ...(query.search
      ? {
          OR: [
            { id: { contains: query.search, mode: "insensitive" } },
            { zap: { name: { contains: query.search, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
}
export function registerWorkflowRuns(router: Router) {
  router.get(
    "/:zapId/runs",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const { zapId } = ZapIdSchema.parse(req.params);
      const query = runListQuerySchema.parse(req.query);
      await findOwnedWorkflow(userId, zapId, "VIEWER");
      const createdAt = runDateFilter(query);
      const summaryWhere: Prisma.ZapRunWhereInput = {
        isTest: false,
        zapId,
        ...(createdAt ? { createdAt } : {}),
      };
      const where: Prisma.ZapRunWhereInput = {
        ...summaryWhere,
        ...(query.status ? { status: query.status } : {}),
        ...(query.search
          ? { id: { contains: query.search, mode: "insensitive" } }
          : {}),
      };
      const [runs, total, statusCounts] = await Promise.all([
        prisma.zapRun.findMany({
          where,
          orderBy: { createdAt: query.sort === "newest" ? "desc" : "asc" },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
          include: {
            steps: {
              orderBy: { sortingOrder: "asc" },
              include: { attempts: { orderBy: { attemptNumber: "asc" } } },
            },
            workflowVersion: { select: { version: true } },
          },
        }),
        prisma.zapRun.count({ where }),
        prisma.zapRun.groupBy({
          by: ["status"],
          where: summaryWhere,
          _count: { _all: true },
        }),
      ]);
      return res.json({
        runs: runs.map(redactRun),
        summary: Object.fromEntries(
          statusCounts.map((entry) => [entry.status, entry._count._all]),
        ),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: Math.ceil(total / query.pageSize),
        },
      });
    }),
  );

  router.get(
    "/runs",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const query = runListQuerySchema.parse(req.query);
      const where = ownedRunWhere(userId, query);
      const summaryWhere = ownedRunWhere(userId, {
        ...query,
        status: undefined,
      });
      const [runs, total, statusCounts] = await Promise.all([
        prisma.zapRun.findMany({
          where,
          orderBy: { createdAt: query.sort === "newest" ? "desc" : "asc" },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
          include: {
            zap: { select: { id: true, name: true } },
            steps: {
              orderBy: { sortingOrder: "asc" },
              include: { attempts: { orderBy: { attemptNumber: "asc" } } },
            },
            workflowVersion: { select: { version: true } },
          },
        }),
        prisma.zapRun.count({ where }),
        prisma.zapRun.groupBy({
          by: ["status"],
          where: summaryWhere,
          _count: { _all: true },
        }),
      ]);
      return res.json({
        runs: runs.map(redactRun),
        summary: Object.fromEntries(
          statusCounts.map((entry) => [entry.status, entry._count._all]),
        ),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: Math.ceil(total / query.pageSize),
        },
      });
    }),
  );

  router.get(
    "/runs/metrics",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const query = runListQuerySchema.parse(req.query);
      const where = ownedRunWhere(userId, query);
      const [runs, retryingSteps, unreadNotifications] = await Promise.all([
        prisma.zapRun.findMany({
          where,
          select: { status: true, startedAt: true, completedAt: true },
        }),
        prisma.zapRunStep.count({
          where: { status: "RETRY_SCHEDULED", zapRun: where },
        }),
        prisma.runNotification.count({ where: { userId, readAt: null } }),
      ]);
      return res.json({
        metrics: {
          ...calculateRunMetrics(runs),
          retryingSteps,
          unreadNotifications,
        },
      });
    }),
  );

  router.get(
    "/notifications",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const query = notificationQuerySchema.parse(req.query);
      const where: Prisma.RunNotificationWhereInput = {
        userId,
        ...(query.unreadOnly ? { readAt: null } : {}),
      };
      const [notifications, total, unread] = await Promise.all([
        prisma.runNotification.findMany({
          where,
          include: {
            zap: { select: { id: true, name: true } },
            zapRun: { select: { id: true, status: true, createdAt: true } },
          },
          orderBy: { createdAt: "desc" },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.runNotification.count({ where }),
        prisma.runNotification.count({ where: { userId, readAt: null } }),
      ]);
      return res.json({
        notifications,
        unread,
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: Math.ceil(total / query.pageSize),
        },
      });
    }),
  );

  router.post(
    "/notifications/read-all",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const result = await prisma.runNotification.updateMany({
        where: { userId, readAt: null },
        data: { readAt: new Date() },
      });
      return res.json({ updated: result.count });
    }),
  );

  router.post(
    "/notifications/:notificationId/read",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const { notificationId } = notificationParamsSchema.parse(req.params);
      const notification = await prisma.runNotification.findFirst({
        where: { id: notificationId, userId },
        select: { id: true },
      });
      if (!notification)
        throw new HttpError(
          404,
          "NOTIFICATION_NOT_FOUND",
          "Notification not found",
        );
      await prisma.runNotification.update({
        where: { id: notificationId },
        data: { readAt: new Date() },
      });
      return res.status(204).send();
    }),
  );

  router.get(
    "/:zapId/runs/:runId",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const { zapId, runId } = runParamsSchema.parse(req.params);
      await findOwnedWorkflow(userId, zapId, "VIEWER");
      const run = await prisma.zapRun.findFirst({
        where: { id: runId, zapId },
        include: {
          steps: {
            orderBy: { sortingOrder: "asc" },
            include: { attempts: { orderBy: { attemptNumber: "asc" } } },
          },
          workflowVersion: { select: { version: true } },
        },
      });
      if (!run)
        throw new HttpError(404, "RUN_NOT_FOUND", "Workflow run not found");
      return res.json({ run: redactRun(run) });
    }),
  );

  router.post(
    "/:zapId/runs/:runId/replay",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const { zapId, runId } = runParamsSchema.parse(req.params);
      await findOwnedWorkflow(userId, zapId);
      const source = await prisma.zapRun.findFirst({
        where: { id: runId, zapId },
        include: { steps: { orderBy: { sortingOrder: "asc" } } },
      });
      if (!source)
        throw new HttpError(404, "RUN_NOT_FOUND", "Workflow run not found");
      if (source.isTest)
        throw new HttpError(
          409,
          "USE_STEP_TEST",
          "Use the editor to retest this action.",
        );
      if (!source.definitionSnapshot)
        throw new HttpError(
          409,
          "RUN_NOT_REPLAYABLE",
          "This run has no saved execution snapshot",
        );
      if (!["FAILED", "DEAD_LETTER"].includes(source.status))
        throw new HttpError(
          409,
          "RUN_NOT_FAILED",
          "Only failed or dead-letter runs can be replayed",
        );
      const snapshot = replaySnapshotSchema.parse(source.definitionSnapshot);
      const actions = source.steps.length
        ? source.steps.map((step) => ({
            sortingOrder: step.sortingOrder,
            actionType: step.actionType,
            connectorVersion: step.connectorVersion,
            input: step.input,
            maxAttempts: step.maxAttempts,
          }))
        : snapshot.actions.map((action) => ({
            sortingOrder: action.sortingOrder,
            actionType: action.availableActionId,
            connectorVersion: action.connectorVersion,
            input: action.actionMetadata as Prisma.InputJsonValue,
            maxAttempts: 3,
          }));
      const replayId = randomUUID();
      const replay = await prisma.zapRun.create({
        data: {
          id: replayId,
          zapId,
          workflowVersionId: source.workflowVersionId,
          definitionSnapshot:
            source.definitionSnapshot as Prisma.InputJsonValue,
          metadata: source.metadata as Prisma.InputJsonValue,
          replayOfId: source.id,
          steps: {
            create: actions.map((action) => ({
              sortingOrder: action.sortingOrder,
              actionType: action.actionType,
              connectorVersion: action.connectorVersion,
              input: action.input as Prisma.InputJsonValue,
              maxAttempts: action.maxAttempts,
              idempotencyKey: `${replayId}:${action.sortingOrder}`,
            })),
          },
          zapRunOutbox: { create: { stage: 0 } },
        },
        include: { steps: { orderBy: { sortingOrder: "asc" } } },
      });
      return res.status(202).json({ run: redactRun(replay) });
    }),
  );
}
