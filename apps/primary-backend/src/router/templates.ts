import { Router } from "express";
import { z } from "zod";
import prisma from "@repo/db/client";
import { authMiddleware } from "../middleware";
import { asyncRoute, HttpError } from "../errors";
import { randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";

export const TemplateDetailsSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();
const params = z.object({ templateId: z.string().uuid() });
const definitionSchema = z.object({
  trigger: z.string().min(1),
  triggerMetadata: z.record(z.unknown()),
  actions: z
    .array(
      z.object({
        id: z.string().min(1),
        disabled: z.boolean().optional(),
        metadata: z.record(z.unknown()),
      }),
    )
    .min(1)
    .max(25),
});
const router = Router();
router.use(authMiddleware);
router.get(
  "/",
  asyncRoute(async (req, res) => {
    const templates = await prisma.workflowTemplate.findMany({
      where: { userId: req.userId! },
      orderBy: { updatedAt: "desc" },
    });
    res.json({ templates });
  }),
);
router.get(
  "/:templateId",
  asyncRoute(async (req, res) => {
    const { templateId } = params.parse(req.params);
    const template = await prisma.workflowTemplate.findFirst({
      where: { id: templateId, userId: req.userId! },
    });
    if (!template)
      throw new HttpError(404, "TEMPLATE_NOT_FOUND", "Template not found");
    res.json({ template });
  }),
);
router.post(
  "/:templateId/use",
  asyncRoute(async (req, res) => {
    const { templateId } = params.parse(req.params);
    const template = await prisma.workflowTemplate.findFirst({
      where: { id: templateId, userId: req.userId! },
    });
    if (!template)
      throw new HttpError(404, "TEMPLATE_NOT_FOUND", "Template not found");
    const definition = definitionSchema.parse(template.definition);
    const [triggerType, actionTypes] = await Promise.all([
      prisma.availableTrigger.findUnique({
        where: { id: definition.trigger },
        select: { id: true },
      }),
      prisma.availableAction.findMany({
        where: { id: { in: definition.actions.map((action) => action.id) } },
        select: { id: true },
      }),
    ]);
    if (
      !triggerType ||
      actionTypes.length !==
        new Set(definition.actions.map((action) => action.id)).size
    )
      throw new HttpError(
        409,
        "TEMPLATE_APP_UNAVAILABLE",
        "This template uses an app that is no longer available",
      );
    const zap = await prisma.$transaction(async (tx) => {
      const draft = await tx.zap.create({
        data: {
          userId: req.userId!,
          name: template.name,
          description: template.description,
          status: "DRAFT",
          triggerId: "",
          webhookSecret: randomBytes(32).toString("base64url"),
          actions: {
            create: definition.actions.map((action, sortingOrder) => ({
              actionId: action.id,
              ...(action.disabled ? { editor: { disabled: true } } : {}),
              sortingOrder,
              metadata: action.metadata as Prisma.InputJsonValue,
            })),
          },
        },
      });
      const trigger = await tx.trigger.create({
        data: {
          zapId: draft.id,
          triggerId: definition.trigger,
          metadata: definition.triggerMetadata as Prisma.InputJsonValue,
        },
      });
      return tx.zap.update({
        where: { id: draft.id },
        data: { triggerId: trigger.id },
      });
    });
    res.status(201).json({ zapId: zap.id });
  }),
);
router.patch(
  "/:templateId",
  asyncRoute(async (req, res) => {
    const { templateId } = params.parse(req.params);
    const input = TemplateDetailsSchema.parse(req.body);
    const result = await prisma.workflowTemplate.updateMany({
      where: { id: templateId, userId: req.userId! },
      data: input,
    });
    if (!result.count)
      throw new HttpError(404, "TEMPLATE_NOT_FOUND", "Template not found");
    const template = await prisma.workflowTemplate.findFirst({
      where: { id: templateId, userId: req.userId! },
    });
    res.json({ template });
  }),
);
router.delete(
  "/:templateId",
  asyncRoute(async (req, res) => {
    const { templateId } = params.parse(req.params);
    const result = await prisma.workflowTemplate.deleteMany({
      where: { id: templateId, userId: req.userId! },
    });
    if (!result.count)
      throw new HttpError(404, "TEMPLATE_NOT_FOUND", "Template not found");
    res.status(204).send();
  }),
);
export const templatesRouter = router;
