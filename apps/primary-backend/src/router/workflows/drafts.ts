import { Router } from "express";
import { randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import prisma from "@repo/db/client";
import { z } from "zod";
import { asyncRoute, HttpError } from "../../errors";
import { authMiddleware } from "../../middleware";
import {
  workflowAction,
  ZapCreateSchema,
  ZapIdSchema,
  ZapListQuerySchema,
  ZapUpdateSchema,
} from "../../types";
import {
  workflowActivationReadiness,
  validateTriggerConfiguration,
} from "../../workflow-definition";
import { templateDefinition } from "../../workflow-template";
import { TemplateDetailsSchema } from "../templates";
import { workflowInclude, findOwnedWorkflow, roleRank } from "./access";
import {
  checkedPollingAuthentication,
  checkedGmail,
  checkedSheets,
} from "./trigger-accounts";
import { ensureAvailableConnectors } from "./availability";

export function registerWorkflowDrafts(router: Router) {
  router.post(
    "/",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const input = ZapCreateSchema.parse(req.body);
      validateTriggerConfiguration(
        input.availableTriggerId,
        input.triggerMetadata ?? {},
      );
      if (input.availableTriggerId === "google-sheets")
        await checkedSheets(userId, input.triggerMetadata?.connectionId);
      if (input.availableTriggerId === "gmail")
        await checkedGmail(userId, input.triggerMetadata?.connectionId);
      if (input.availableTriggerId === "polling")
        await checkedPollingAuthentication(
          userId,
          input.triggerMetadata?.connectionId,
        );
      await ensureAvailableConnectors(
        userId,
        input.availableTriggerId,
        input.actions,
      );
      const workflow = await prisma.$transaction(
        async (tx: Prisma.TransactionClient) => {
          const zap = await tx.zap.create({
            data: {
              userId,
              name: input.name,
              description: input.description,
              triggerId: "",
              webhookSecret: randomBytes(32).toString("base64url"),
              actions: {
                create: input.actions.map((action, sortingOrder) => ({
                  actionId: action.availableActionId,
                  ...(action.editor
                    ? { editor: action.editor as Prisma.InputJsonValue }
                    : {}),
                  sortingOrder,
                  metadata: (action.actionMetadata ??
                    {}) as Prisma.InputJsonValue,
                })),
              },
            },
          });
          const trigger = await tx.trigger.create({
            data: {
              zapId: zap.id,
              triggerId: input.availableTriggerId,
              metadata: (input.triggerMetadata ?? {}) as Prisma.InputJsonValue,
            },
          });
          return tx.zap.update({
            where: { id: zap.id },
            data: { triggerId: trigger.id },
            include: workflowInclude,
          });
        },
      );
      return res.status(201).json({ zapId: workflow.id, zap: workflow });
    }),
  );

  router.get(
    "/",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const query = ZapListQuerySchema.parse(req.query);
      const where: Prisma.ZapWhereInput = {
        AND: [
          {
            OR: [
              { userId },
              { organization: { members: { some: { userId } } } },
            ],
          },
          ...(query.search
            ? [
                {
                  OR: [
                    {
                      name: {
                        contains: query.search,
                        mode: "insensitive" as const,
                      },
                    },
                    {
                      description: {
                        contains: query.search,
                        mode: "insensitive" as const,
                      },
                    },
                  ],
                },
              ]
            : []),
        ],
        ...(query.status ? { status: query.status } : {}),
        ...(query.favorite === "true"
          ? { favorites: { some: { userId } } }
          : {}),
      };
      const [zaps, total, memberships] = await Promise.all([
        prisma.zap.findMany({
          where,
          include: {
            ...workflowInclude,
            favorites: { where: { userId }, select: { userId: true } },
          },
          orderBy: { updatedAt: "desc" },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.zap.count({ where }),
        prisma.organizationMember.findMany({
          where: { userId },
          select: { organizationId: true, role: true },
        }),
      ]);
      const roles = new Map(
        memberships.map((membership) => [
          membership.organizationId,
          membership.role,
        ]),
      );
      return res.json({
        zaps: zaps.map(({ favorites, ...zap }) => {
          const accessRole =
            zap.userId === userId
              ? "OWNER"
              : zap.organizationId
                ? roles.get(zap.organizationId)
                : "VIEWER";
          return {
            ...zap,
            webhookSecret:
              roleRank[accessRole ?? "VIEWER"] >= roleRank.ADMIN
                ? zap.webhookSecret
                : "",
            accessRole,
            isFavorite: favorites.length > 0,
            activation: workflowActivationReadiness(zap),
          };
        }),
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
    "/:zapId/template",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { zapId } = ZapIdSchema.parse(req.params);
      const input = TemplateDetailsSchema.parse(req.body);
      const source = await findOwnedWorkflow(req.userId!, zapId, "VIEWER");
      const template = await prisma.workflowTemplate.create({
        data: {
          userId: req.userId!,
          name: input.name,
          description: input.description ?? null,
          definition: templateDefinition(source),
        },
      });
      res.status(201).json({ template });
    }),
  );

  router.get(
    "/:zapId/export",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { zapId } = ZapIdSchema.parse(req.params);
      const workflow = await findOwnedWorkflow(req.userId!, zapId, "VIEWER");
      res.json({
        version: 1,
        workflow: {
          name: workflow.name,
          description: workflow.description,
          trigger: {
            id: workflow.trigger?.triggerId,
            metadata: workflow.trigger?.metadata ?? {},
          },
          actions: workflow.actions.map((action) => ({
            id: action.actionId,
            ...(action.editor ? { editor: action.editor } : {}),
            metadata: action.metadata,
          })),
        },
      });
    }),
  );

  router.put(
    "/:zapId/favorite",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const { zapId } = ZapIdSchema.parse(req.params);
      const { favorite } = z
        .object({ favorite: z.boolean() })
        .strict()
        .parse(req.body);
      await findOwnedWorkflow(userId, zapId, "VIEWER");
      if (favorite) {
        await prisma.workflowFavorite.upsert({
          where: { userId_zapId: { userId, zapId } },
          create: { userId, zapId },
          update: {},
        });
      } else {
        await prisma.workflowFavorite.deleteMany({ where: { userId, zapId } });
      }
      res.json({ isFavorite: favorite });
    }),
  );

  router.post(
    "/import",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const input = z
        .object({
          version: z.literal(1).default(1),
          workflow: z.object({
            name: z.string().trim().min(1).max(120),
            description: z.string().max(1000).nullable().optional(),
            trigger: z.object({
              id: z.string().min(1),
              metadata: z.record(z.string(), z.unknown()).default({}),
            }),
            actions: z
              .array(
                z.object({
                  id: z.string().min(1),
                  editor: workflowAction.shape.editor,
                  metadata: z.record(z.string(), z.unknown()).default({}),
                }),
              )
              .min(1)
              .max(25),
          }),
        })
        .parse(req.body);
      const createInput = {
        name: input.workflow.name,
        description: input.workflow.description,
        availableTriggerId: input.workflow.trigger.id,
        triggerMetadata: input.workflow.trigger.metadata,
        actions: input.workflow.actions.map((action) => ({
          availableActionId: action.id,
          editor: action.editor,
          actionMetadata: action.metadata,
        })),
      };
      await ensureAvailableConnectors(
        req.userId!,
        createInput.availableTriggerId,
        createInput.actions,
      );
      const workflow = await prisma.$transaction(async (tx) => {
        const zap = await tx.zap.create({
          data: {
            userId: req.userId!,
            name: createInput.name,
            status: "DRAFT",
            description: createInput.description,
            triggerId: "",
            webhookSecret: randomBytes(32).toString("base64url"),
            actions: {
              create: createInput.actions.map((action, sortingOrder) => ({
                actionId: action.availableActionId,
                ...(action.editor
                  ? { editor: action.editor as Prisma.InputJsonValue }
                  : {}),
                sortingOrder,
                metadata: action.actionMetadata as Prisma.InputJsonValue,
              })),
            },
          },
        });
        await tx.trigger.create({
          data: {
            zapId: zap.id,
            triggerId: createInput.availableTriggerId,
            metadata: createInput.triggerMetadata as Prisma.InputJsonValue,
          },
        });
        return tx.zap.update({
          where: { id: zap.id },
          data: {
            triggerId: (
              await tx.trigger.findUniqueOrThrow({ where: { zapId: zap.id } })
            ).id,
          },
          include: workflowInclude,
        });
      });
      res.status(201).json({ zapId: workflow.id, zap: workflow });
    }),
  );

  router.patch(
    "/:zapId",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const { zapId } = ZapIdSchema.parse(req.params);
      const input = ZapUpdateSchema.parse(req.body);
      const current = await findOwnedWorkflow(userId, zapId);
      if (current.status === "ARCHIVED")
        throw new HttpError(
          409,
          "WORKFLOW_ARCHIVED",
          "Archived workflows cannot be edited",
        );
      // Metadata edits must also work for incomplete drafts.
      if (
        !input.availableTriggerId &&
        !input.triggerMetadata &&
        !input.actions
      ) {
        const zap = await prisma.zap.update({
          where: { id: zapId },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.description !== undefined
              ? { description: input.description }
              : {}),
            ...(input.requireSignature !== undefined
              ? { requireSignature: input.requireSignature }
              : {}),
          },
          include: workflowInclude,
        });
        return res.json({ zap });
      }
      const triggerId = input.availableTriggerId ?? current.trigger?.triggerId;
      if (!triggerId)
        throw new HttpError(
          400,
          "WORKFLOW_TRIGGER_REQUIRED",
          "Workflow must have a trigger",
        );
      const triggerConfiguration = validateTriggerConfiguration(
        triggerId,
        input.triggerMetadata ?? current.trigger?.metadata ?? {},
      );
      if (triggerId === "google-sheets")
        await checkedSheets(current.userId, triggerConfiguration.connectionId);
      if (triggerId === "gmail")
        await checkedGmail(current.userId, triggerConfiguration.connectionId);
      if (triggerId === "polling")
        await checkedPollingAuthentication(
          current.userId,
          triggerConfiguration.connectionId,
        );
      const actions =
        input.actions ??
        current.actions.map((action) => ({
          availableActionId: action.actionId,
          actionMetadata: action.metadata as Record<string, unknown>,
        }));
      await ensureAvailableConnectors(userId, triggerId, actions);
      const workflow = await prisma.$transaction(
        async (tx: Prisma.TransactionClient) => {
          if (input.availableTriggerId || input.triggerMetadata) {
            await tx.trigger.update({
              where: { zapId },
              data: {
                ...(input.availableTriggerId
                  ? { triggerId: input.availableTriggerId }
                  : {}),
                ...(input.triggerMetadata
                  ? {
                      metadata: input.triggerMetadata as Prisma.InputJsonValue,
                    }
                  : {}),
              },
            });
          }
          if (input.actions) {
            await tx.action.deleteMany({ where: { zapId } });
            await tx.action.createMany({
              data: input.actions.map((action, sortingOrder) => ({
                zapId,
                actionId: action.availableActionId,
                ...(action.editor
                  ? { editor: action.editor as Prisma.InputJsonValue }
                  : {}),
                sortingOrder,
                metadata: (action.actionMetadata ??
                  {}) as Prisma.InputJsonValue,
              })),
            });
          }
          return tx.zap.update({
            where: { id: zapId },
            data: {
              ...(input.name ? { name: input.name } : {}),
              ...(input.description !== undefined
                ? { description: input.description }
                : {}),
              ...(input.requireSignature !== undefined
                ? { requireSignature: input.requireSignature }
                : {}),
            },
            include: workflowInclude,
          });
        },
      );
      return res.json({ zap: workflow });
    }),
  );

  router.post(
    "/:zapId/share",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { zapId } = ZapIdSchema.parse(req.params);
      const input = z
        .object({ organizationId: z.string().uuid() })
        .parse(req.body);
      await findOwnedWorkflow(req.userId!, zapId, "ADMIN");
      const member = await prisma.organizationMember.findUnique({
        where: {
          organizationId_userId: {
            organizationId: input.organizationId,
            userId: req.userId!,
          },
        },
      });
      if (!member || !["OWNER", "ADMIN", "EDITOR"].includes(member.role))
        throw new HttpError(
          403,
          "ROLE_REQUIRED",
          "Editor access is required to share workflows",
        );
      const updated = await prisma.zap.update({
        where: { id: zapId },
        data: { organizationId: input.organizationId },
        include: workflowInclude,
      });
      await prisma.auditEvent.create({
        data: {
          organizationId: input.organizationId,
          actorId: req.userId!,
          action: "workflow.shared",
          resourceType: "zap",
          resourceId: zapId,
        },
      });
      res.json({ zap: updated });
    }),
  );
}
