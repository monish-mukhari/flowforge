import { restartPlan } from "../../replay-plan";
import { queuedSteps } from "@repo/db/queued-steps";
import { resumeStage } from "../../resume-run";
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
import { findOwnedWorkflow, requireWorkflowAccess, roleRank } from "./access";

async function executableWorkflow(userId: number, zapId: string) {
  const { workflow, accessRole } = await requireWorkflowAccess(
    userId,
    zapId,
    "VIEWER",
  );
  const minimum =
    workflow.manualRole === "ADMIN"
      ? "ADMIN"
      : workflow.manualRole === "OWNER"
        ? "OWNER"
        : "EDITOR";
  if (roleRank[accessRole] < roleRank[minimum])
    throw new HttpError(
      403,
      "WORKFLOW_ROLE_REQUIRED",
      "You cannot start this workflow manually.",
    );
  return workflow;
}
const runListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(10),
    status: z
      .enum([
        "QUEUED",
        "WAITING_APPROVAL",
        "CANCELLED",
        "RUNNING",
        "SUCCEEDED",
        "FAILED",
        "DEAD_LETTER",
      ])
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
    "/:zapId/runs/manual",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { zapId } = ZapIdSchema.parse(req.params);
      const workflow = await executableWorkflow(req.userId!, zapId);
      const { metadata, version } = z
        .object({
          metadata: z.record(z.string(), z.unknown()),
          version: z.number().int().positive(),
        })
        .strict()
        .parse(req.body);
      if (
        workflow.status !== "PUBLISHED" ||
        workflow.publishedVersion !== version
      )
        throw new HttpError(
          409,
          "VERSION_CHANGED",
          "Refresh and choose the current published version.",
        );
      const published = await prisma.workflowVersion.findUnique({
        where: { zapId_version: { zapId, version } },
      });
      if (!published)
        throw new HttpError(
          409,
          "NO_VERSION",
          "Publish a workflow before running it.",
        );
      const { actions } = replaySnapshotSchema.parse(published.definition);
      if (!actions.length)
        throw new HttpError(
          409,
          "NO_ACTIONS",
          "Publish a workflow with actions.",
        );
      const id = randomUUID();
      const run = await prisma.zapRun.create({
        data: {
          id,
          zapId,
          workflowVersionId: published.id,
          definitionSnapshot: published.definition as Prisma.InputJsonValue,
          metadata: metadata as Prisma.InputJsonValue,
          ...queuedSteps(actions, id),
        },
        include: {
          steps: {
            orderBy: { sortingOrder: "asc" },
            include: { attempts: true },
          },
        },
      });
      return res.status(202).json({ run: redactRun(run) });
    }),
  );

  router.post(
    "/:zapId/runs/:runId/replay",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const { zapId, runId } = runParamsSchema.parse(req.params);
      await executableWorkflow(userId, zapId);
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
      const snapshot = replaySnapshotSchema.parse(source.definitionSnapshot);
      const { mode, stepId } = z
        .object({
          mode: z.enum(["full", "resume", "from"]).default("full"),
          stepId: z.string().uuid().optional(),
        })
        .strict()
        .parse(req.body ?? {});
      const partial = mode !== "full";
      if (
        !["FAILED", "DEAD_LETTER"].includes(source.status) &&
        !(mode === "from" && source.status === "SUCCEEDED")
      )
        throw new HttpError(
          409,
          "RUN_NOT_FAILED",
          "Select a completed run or replay a failed run.",
        );
      const restart =
        mode === "from" ? restartPlan(source.steps, stepId) : undefined;
      const stage =
        restart?.stage ?? (mode === "resume" ? resumeStage(source.steps) : 0);
      const checkpoints = restart?.steps ?? source.steps;
      const actions =
        source.steps.length &&
        (partial || !source.steps.some((s) => s.iteration !== null))
          ? checkpoints.map((step) => ({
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
            create: actions.map((action, index) => {
              const original = checkpoints[index];
              const preserve =
                partial &&
                original &&
                (index < stage ||
                  (restart
                    ? restart.skip.has(index)
                    : original.status === "SKIPPED"));
              return {
                ...(partial && original
                  ? {
                      sourceOrder: original.sourceOrder,
                      loopOrder: original.loopOrder,
                      iteration: original.iteration,
                    }
                  : {}),
                ...(preserve
                  ? {
                      status: original.status,
                      output: original.output ?? undefined,
                      completedAt: original.completedAt,
                    }
                  : {}),
                sortingOrder: action.sortingOrder,
                actionType: action.actionType,
                connectorVersion: action.connectorVersion,
                input: action.input as Prisma.InputJsonValue,
                maxAttempts: action.maxAttempts,
                idempotencyKey: `${replayId}:${action.sortingOrder}`,
              };
            }),
          },
          zapRunOutbox: { create: { stage } },
        },
        include: {
          steps: {
            orderBy: { sortingOrder: "asc" },
            include: { attempts: true },
          },
        },
      });
      return res.status(202).json({ run: redactRun(replay) });
    }),
  );
}
