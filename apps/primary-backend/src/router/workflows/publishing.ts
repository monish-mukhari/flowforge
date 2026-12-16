import {
  sheetsBaseline,
  type SheetsCheckpoint,
} from "@repo/connectors/providers/google/sheets/trigger";
import { ProviderActionError } from "@repo/connectors/shared/http-client";
import {
  GmailClient,
  GmailError,
} from "@repo/connectors/providers/google/gmail/client";
import { Router } from "express";
import { randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import prisma from "@repo/db/client";
import { asyncRoute, HttpError } from "../../errors";
import { authMiddleware } from "../../middleware";
import { ZapIdSchema, ZapReorderSchema } from "../../types";
import { createDefinitionSnapshot } from "../../workflow-definition";
import {
  workflowInclude,
  findOwnedWorkflow,
  requireWorkflowAccess,
} from "./access";
import {
  checkedPollingAuthentication,
  checkedGmail,
  gmailClient,
  checkedSheets,
  sheetsToken,
} from "./trigger-accounts";
import { ensureAvailableConnectors } from "./availability";

export function registerWorkflowPublishing(router: Router) {
  router.post(
    "/:zapId/publish",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const { zapId } = ZapIdSchema.parse(req.params);
      const { workflow, accessRole } = await requireWorkflowAccess(
        userId,
        zapId,
      );
      if (workflow.organizationId && accessRole === "EDITOR") {
        const approval = await prisma.publishApproval.findFirst({
          where: {
            organizationId: workflow.organizationId,
            zapId,
            status: "APPROVED",
            createdAt: { gte: workflow.updatedAt },
          },
          orderBy: { reviewedAt: "desc" },
        });
        if (!approval)
          throw new HttpError(
            409,
            "PUBLISH_APPROVAL_REQUIRED",
            "An owner or admin must approve this workflow before an editor can publish it",
          );
      }
      if (workflow.status === "ARCHIVED")
        throw new HttpError(
          409,
          "WORKFLOW_ARCHIVED",
          "Archived workflows cannot be published",
        );
      if (!workflow.trigger)
        throw new HttpError(
          400,
          "WORKFLOW_TRIGGER_REQUIRED",
          "Workflow must have a trigger before it can be published",
        );
      await ensureAvailableConnectors(
        userId,
        workflow.trigger.triggerId,
        workflow.actions.map((action) => ({
          availableActionId: action.actionId,
          actionMetadata: action.metadata as Record<string, unknown>,
        })),
      );
      const definition = createDefinitionSnapshot(workflow);
      if (workflow.trigger?.triggerId === "polling")
        await checkedPollingAuthentication(
          workflow.userId,
          (workflow.trigger.metadata as Record<string, unknown>)?.connectionId,
        );
      let sheetBaseline: SheetsCheckpoint | undefined;
      if (workflow.trigger.triggerId === "google-sheets") {
        try {
          sheetBaseline = await sheetsBaseline(
            await sheetsToken(
              workflow.userId,
              (workflow.trigger.metadata as Record<string, unknown>)
                .connectionId,
            ),
            workflow.trigger.metadata,
            AbortSignal.timeout(120000),
          );
        } catch (error) {
          if (error instanceof HttpError) throw error;
          throw new HttpError(
            400,
            "SHEETS_BASELINE_FAILED",
            error instanceof ProviderActionError
              ? error.message
              : "Could not establish the Google Sheets trigger baseline.",
          );
        }
      }
      let gmailBaseline:
        | Awaited<ReturnType<GmailClient["baseline"]>>
        | undefined;
      if (workflow.trigger.triggerId === "gmail") {
        try {
          gmailBaseline = await (
            await gmailClient(
              workflow.userId,
              (workflow.trigger.metadata as Record<string, unknown>)
                .connectionId,
            )
          ).baseline();
        } catch (error) {
          if (error instanceof HttpError) throw error;
          throw new HttpError(
            400,
            "GMAIL_BASELINE_FAILED",
            error instanceof GmailError
              ? error.message
              : "Could not initialize Gmail polling. Reconnect the account and try again.",
          );
        }
      }
      const result = await prisma.$transaction(
        async (tx: Prisma.TransactionClient) => {
          const latest = await tx.workflowVersion.aggregate({
            where: { zapId },
            _max: { version: true },
          });
          const version = (latest._max.version ?? 0) + 1;
          const published = await tx.workflowVersion.create({
            data: { zapId, version, definition },
          });
          if (sheetBaseline)
            await tx.connectorTriggerState.create({
              data: {
                zapId,
                versionId: published.id,
                checkpoint: sheetBaseline as unknown as Prisma.InputJsonValue,
              },
            });
          if (gmailBaseline)
            await tx.gmailTriggerState.create({
              data: {
                zapId,
                versionId: published.id,
                checkpoint: gmailBaseline as unknown as Prisma.InputJsonValue,
              },
            });
          const zap = await tx.zap.update({
            where: { id: zapId },
            data: {
              status: "PUBLISHED",
              publishedVersion: version,
              publishedAt: published.publishedAt,
              pausedAt: null,
            },
            include: workflowInclude,
          });
          return { zap, version: published };
        },
        { isolationLevel: "Serializable" },
      );
      if (workflow.organizationId)
        await prisma.auditEvent.create({
          data: {
            organizationId: workflow.organizationId,
            actorId: userId,
            action: "workflow.published",
            resourceType: "zap",
            resourceId: zapId,
            metadata: { version: result.version.version },
          },
        });
      return res.status(201).json(result);
    }),
  );

  router.post(
    "/:zapId/pause",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const { zapId } = ZapIdSchema.parse(req.params);
      const workflow = await findOwnedWorkflow(userId, zapId);
      if (workflow.status !== "PUBLISHED")
        throw new HttpError(
          409,
          "INVALID_WORKFLOW_STATE",
          "Only published workflows can be paused",
        );
      const zap = await prisma.zap.update({
        where: { id: zapId },
        data: { status: "PAUSED", pausedAt: new Date() },
        include: workflowInclude,
      });
      return res.json({ zap });
    }),
  );

  router.post(
    "/:zapId/resume",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const { zapId } = ZapIdSchema.parse(req.params);
      const workflow = await findOwnedWorkflow(userId, zapId);
      if (workflow.status !== "PAUSED" || !workflow.publishedVersion)
        throw new HttpError(
          409,
          "INVALID_WORKFLOW_STATE",
          "Only paused published workflows can be resumed",
        );
      createDefinitionSnapshot(workflow);
      await ensureAvailableConnectors(
        userId,
        workflow.trigger!.triggerId,
        workflow.actions.map((action) => ({
          availableActionId: action.actionId,
          actionMetadata: action.metadata as Record<string, unknown>,
        })),
      );
      const triggerMetadata = workflow.trigger!.metadata as Record<
        string,
        unknown
      >;
      if (workflow.trigger!.triggerId === "polling")
        await checkedPollingAuthentication(
          workflow.userId,
          triggerMetadata.connectionId,
        );
      if (workflow.trigger!.triggerId === "gmail")
        await checkedGmail(workflow.userId, triggerMetadata.connectionId);
      if (workflow.trigger!.triggerId === "google-sheets")
        await checkedSheets(workflow.userId, triggerMetadata.connectionId);
      const zap = await prisma.zap.update({
        where: { id: zapId },
        data: { status: "PUBLISHED", pausedAt: null },
        include: workflowInclude,
      });
      return res.json({ zap });
    }),
  );

  router.post(
    "/:zapId/archive",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const { zapId } = ZapIdSchema.parse(req.params);
      await findOwnedWorkflow(userId, zapId, "ADMIN");
      const zap = await prisma.zap.update({
        where: { id: zapId },
        data: { status: "ARCHIVED", archivedAt: new Date(), pausedAt: null },
        include: workflowInclude,
      });
      return res.json({ zap });
    }),
  );

  router.post(
    "/:zapId/duplicate",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const { zapId } = ZapIdSchema.parse(req.params);
      const source = await findOwnedWorkflow(userId, zapId, "VIEWER");
      if (!source.trigger)
        throw new HttpError(
          409,
          "WORKFLOW_TRIGGER_REQUIRED",
          "Workflow has no trigger to duplicate",
        );
      const sourceTrigger = source.trigger;
      const duplicate = await prisma.$transaction(
        async (tx: Prisma.TransactionClient) => {
          const zap = await tx.zap.create({
            data: {
              userId,
              name: `${source.name} copy`.slice(0, 120),
              description: source.description,
              triggerId: "",
              webhookSecret: randomBytes(32).toString("base64url"),
              requireSignature: source.requireSignature,
              actions: {
                create: source.actions.map((action) => ({
                  actionId: action.actionId,
                  editor: action.editor as Prisma.InputJsonValue,
                  sortingOrder: action.sortingOrder,
                  metadata: action.metadata as Prisma.InputJsonValue,
                })),
              },
            },
          });
          const trigger = await tx.trigger.create({
            data: {
              zapId: zap.id,
              triggerId: sourceTrigger.triggerId,
              metadata: sourceTrigger.metadata as Prisma.InputJsonValue,
            },
          });
          return tx.zap.update({
            where: { id: zap.id },
            data: { triggerId: trigger.id },
            include: workflowInclude,
          });
        },
      );
      return res.status(201).json({ zapId: duplicate.id, zap: duplicate });
    }),
  );

  router.put(
    "/:zapId/actions/order",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const { zapId } = ZapIdSchema.parse(req.params);
      const { actionIds } = ZapReorderSchema.parse(req.body);
      const workflow = await findOwnedWorkflow(userId, zapId);
      const existingIds = new Set(workflow.actions.map((action) => action.id));
      if (
        actionIds.length !== existingIds.size ||
        new Set(actionIds).size !== actionIds.length ||
        actionIds.some((id) => !existingIds.has(id))
      )
        throw new HttpError(
          400,
          "INVALID_ACTION_ORDER",
          "Action order must contain every workflow action exactly once",
        );
      await prisma.$transaction(
        actionIds.map((id, sortingOrder) =>
          prisma.action.update({ where: { id }, data: { sortingOrder } }),
        ),
      );
      const zap = await findOwnedWorkflow(userId, zapId);
      return res.json({ zap });
    }),
  );

  router.get(
    "/:zapId/versions",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const { zapId } = ZapIdSchema.parse(req.params);
      await findOwnedWorkflow(userId, zapId, "VIEWER");
      const versions = await prisma.workflowVersion.findMany({
        where: { zapId },
        orderBy: { version: "desc" },
      });
      return res.json({ versions });
    }),
  );
}
