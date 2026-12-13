import { Router } from "express";
import { randomBytes } from "node:crypto";
import prisma from "@repo/db/client";
import { asyncRoute } from "../../errors";
import { authMiddleware } from "../../middleware";
import { ZapIdSchema } from "../../types";
import { redactRunData } from "../../run-redaction";
import {
  workflowInclude,
  findOwnedWorkflow,
  requireWorkflowAccess,
  roleRank,
} from "./access";

export function registerWorkflowManagement(router: Router) {
  router.get(
    "/:zapId/test-captures/latest",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const { zapId } = ZapIdSchema.parse(req.params);
      await findOwnedWorkflow(userId, zapId, "VIEWER");
      const capture = await prisma.testTriggerCapture.findFirst({
        where: { zapId, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: "desc" },
      });
      res.setHeader("Cache-Control", "no-store");
      return res.json({
        capture: capture
          ? { ...capture, payload: redactRunData(capture.payload) }
          : null,
      });
    }),
  );

  router.post(
    "/:zapId/webhook-secret/rotate",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const { zapId } = ZapIdSchema.parse(req.params);
      await findOwnedWorkflow(userId, zapId, "ADMIN");
      const zap = await prisma.zap.update({
        where: { id: zapId },
        data: { webhookSecret: randomBytes(32).toString("base64url") },
        include: workflowInclude,
      });
      return res.json({ zap });
    }),
  );

  router.delete(
    "/:zapId",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const { zapId } = ZapIdSchema.parse(req.params);
      await findOwnedWorkflow(userId, zapId, "ADMIN");
      await prisma.zap.delete({ where: { id: zapId } });
      return res.status(204).send();
    }),
  );

  router.get(
    "/:zapId",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const { zapId } = ZapIdSchema.parse(req.params);
      const { workflow: zap, accessRole } = await requireWorkflowAccess(
        userId,
        zapId,
        "VIEWER",
      );
      return res.json({
        zap: {
          ...zap,
          webhookSecret:
            roleRank[accessRole] >= roleRank.ADMIN ? zap.webhookSecret : "",
          accessRole,
        },
      });
    }),
  );
}
