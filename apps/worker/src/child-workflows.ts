import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import prisma from "@repo/db/client";
import { queuedSteps } from "@repo/db/queued-steps";
import { boundedJson } from "@repo/connectors/builtins/data-values";
import type { ClaimedStep } from "./step-lease";

const request = z.object({
  targets: z.array(z.string().uuid()).min(1).max(4),
  input: z.record(z.string(), z.unknown()),
});
const definition = z.object({
  actions: z
    .array(
      z.object({
        availableActionId: z.string(),
        actionMetadata: z.record(z.string(), z.unknown()),
        sortingOrder: z.number().int(),
        connectorVersion: z.number().int().optional(),
      }),
    )
    .min(1),
});
export async function callChildren(step: ClaimedStep, payload: unknown) {
  const { input, targets } = request.parse(payload);
  const parent = step.zapRun.zap;
  if (new Set(targets).size !== targets.length || targets.includes(parent.id))
    throw new Error("Choose distinct child workflows.");
  const runs = await prisma.$transaction(async (tx) => {
    const runs = [];
    for (const zapId of targets) {
      const idempotencyKey = "child:" + step.id + ":" + zapId;
      const existing = await tx.zapRun.findUnique({
        where: { zapId_idempotencyKey: { zapId, idempotencyKey } },
        select: { id: true, status: true, createdAt: true },
      });
      if (existing) {
        runs.push(existing);
        continue;
      }
      const workflow = await tx.zap.findFirst({
        where: { id: zapId, userId: parent.userId, status: "PUBLISHED" },
        select: { publishedVersion: true },
      });
      if (!workflow?.publishedVersion)
        throw new Error("Choose a published workflow you own.");
      const published = await tx.workflowVersion.findUniqueOrThrow({
        where: { zapId_version: { zapId, version: workflow.publishedVersion } },
      });
      const { actions } = definition.parse(published.definition);
      const first = actions[0]!;
      if (
        first.availableActionId !== "flow-control" ||
        first.actionMetadata.event !== "callable" ||
        first.actionMetadata.parentId !== parent.id ||
        actions.some(
          (a) =>
            a.availableActionId === "flow-control" &&
            a.actionMetadata.event === "invoke",
        )
      )
        throw new Error(
          "Start each child with Allow parent and keep nested calls one level deep.",
        );
      const id = randomUUID();
      runs.push(
        await tx.zapRun.create({
          data: {
            id,
            zapId,
            idempotencyKey,
            workflowVersionId: published.id,
            definitionSnapshot: published.definition as Prisma.InputJsonValue,
            metadata: input as Prisma.InputJsonValue,
            ...queuedSteps(actions, id),
          },
          select: { id: true, status: true, createdAt: true },
        }),
      );
    }
    return runs;
  });
  if (
    runs.some((r) => ["FAILED", "CANCELLED", "DEAD_LETTER"].includes(r.status))
  )
    throw new Error("A child workflow did not complete successfully.");
  if (runs.some((r) => r.status !== "SUCCEEDED")) {
    if (runs.some((r) => Date.now() - r.createdAt.getTime() > 3600000))
      throw new Error("Child workflows exceeded one hour.");
    return { waitingForChildren: true };
  }
  const results = await Promise.all(
    runs.map(async (run) => {
      const response = await prisma.zapRunStep.findFirst({
        where: {
          zapRunId: run.id,
          status: "SUCCEEDED",
          actionType: "flow-control",
          input: { path: ["event"], equals: "return" },
        },
        orderBy: { sortingOrder: "desc" },
        select: { output: true },
      });
      return {
        runId: run.id,
        value: (response?.output as { value?: unknown } | null)?.value ?? null,
      };
    }),
  );
  boundedJson({ results });
  return { results };
}

export async function deferParent(
  tx: Prisma.TransactionClient,
  step: ClaimedStep,
  now: Date,
) {
  const availableAt = new Date(
    now.getTime() + Math.min(60000, 2000 * Math.max(1, step.attemptCount)),
  );
  await tx.zapRunStep.update({
    where: { id: step.id },
    data: {
      status: "PENDING",
      nextAttemptAt: availableAt,
      completedAt: null,
      output: Prisma.DbNull,
    },
  });
  await tx.zapRunOutbox.upsert({
    where: { zapRunId: step.zapRunId },
    create: { zapRunId: step.zapRunId, stage: step.sortingOrder, availableAt },
    update: { stage: step.sortingOrder, availableAt },
  });
}
