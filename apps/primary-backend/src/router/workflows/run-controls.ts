import type { Router } from "express";
import prisma from "@repo/db/client";
import { z } from "zod";
import { ZapIdSchema } from "../../types";
import { asyncRoute, HttpError } from "../../errors";
import { authMiddleware } from "../../middleware";
import { findOwnedWorkflow } from "./access";

export function registerRunControls(router: Router) {
  router.post(
    "/:zapId/runs/:runId/control",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { zapId, runId } = ZapIdSchema.extend({
        runId: z.string().uuid(),
      }).parse(req.params);
      const decision = z
        .discriminatedUnion("action", [
          z.object({ action: z.literal("approve"), stepId: z.string().uuid() }),
          z.object({ action: z.literal("cancel") }),
        ])
        .parse(req.body);
      await findOwnedWorkflow(
        req.userId!,
        zapId,
        decision.action === "approve" ? "ADMIN" : "EDITOR",
      );
      await prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<
          { status: string }[]
        >`SELECT "status" FROM "ZapRun" WHERE "id"=${runId} AND "zap_id"=${zapId} AND NOT "is_test" FOR UPDATE`;
        const run = locked[0];
        if (!run) throw new HttpError(404, "RUN_NOT_FOUND", "Run not found.");
        const steps = await tx.zapRunStep.findMany({
          where: { zapRunId: runId },
          orderBy: { sortingOrder: "asc" },
          select: {
            id: true,
            status: true,
            sortingOrder: true,
            actionType: true,
            input: true,
            output: true,
          },
        });
        const stale = () =>
          new HttpError(
            409,
            "RUN_CHANGED",
            "This run changed. Refresh the run before continuing.",
          );
        if (decision.action === "cancel") {
          if (!["QUEUED", "RUNNING", "WAITING_APPROVAL"].includes(run.status))
            throw stale();
          if (steps.some((s) => s.status === "RUNNING"))
            throw new HttpError(
              409,
              "ACTION_ACTIVE",
              "An action is executing. Cancel between actions or while waiting.",
            );
          const completedAt = new Date();
          await tx.zapRunStep.updateMany({
            where: {
              zapRunId: runId,
              status: { in: ["PENDING", "RETRY_SCHEDULED"] },
            },
            data: { status: "SKIPPED", completedAt },
          });
          await tx.zapRunOutbox.deleteMany({ where: { zapRunId: runId } });
          await tx.zapRun.update({
            where: { id: runId },
            data: { status: "CANCELLED", completedAt },
          });
          return;
        }
        const gate = steps.filter((s) => s.status === "SUCCEEDED").at(-1);
        const next = steps.find((s) => s.status === "PENDING");
        if (
          run.status !== "WAITING_APPROVAL" ||
          !next ||
          gate?.id !== decision.stepId ||
          gate.actionType !== "flow-control" ||
          (gate.input as { event: string }).event !== "approval"
        )
          throw stale();
        await tx.zapRunStep.update({
          where: { id: gate.id },
          data: {
            output: {
              ...(gate.output as object),
              approvedBy: req.userId!,
              approvedAt: new Date().toISOString(),
            },
          },
        });
        await tx.zapRun.update({
          where: { id: runId },
          data: { status: "QUEUED" },
        });
        await tx.zapRunOutbox.create({
          data: { zapRunId: runId, stage: next.sortingOrder },
        });
      });
      res.json({ ok: true });
    }),
  );
}
