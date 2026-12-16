import { deferParent } from "./child-workflows";
import { expandLoop } from "./expand-loop";
import type { Logger } from "pino";
import { actionEvent, skippedSteps } from "@repo/connectors/catalog";
import prisma from "@repo/db/client";
import type { Prisma } from "@prisma/client";
import { AIActionError } from "@repo/ai/client";
import { settleJonaCredits } from "@repo/db/jona-credits";
import {
  executionErrorMessage,
  retryDelayMs,
  shouldRetry,
} from "./execution-policy";
import { type ClaimedStep } from "./step-lease";

export async function completeStep(
  step: ClaimedStep,
  output: Record<string, unknown>,
  config: { WORKER_ID: string },
) {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const released = await tx.zapRunStep.updateMany({
      where: {
        id: step.id,
        status: "RUNNING",
        leaseOwner: config.WORKER_ID,
        attemptCount: step.attemptCount,
      },
      data: {
        status: "SUCCEEDED",
        output: output as Prisma.InputJsonValue,
        lastError: null,
        leaseOwner: null,
        leaseExpiresAt: null,
        completedAt: now,
      },
    });
    if (released.count !== 1)
      throw new Error("Worker lease was lost before completion");
    if (step.actionType === "ai")
      await settleJonaCredits(tx, step.id, output.continued !== true);
    await tx.zapRunAttempt.update({
      where: {
        zapRunStepId_attemptNumber: {
          zapRunStepId: step.id,
          attemptNumber: step.attemptCount,
        },
      },
      data: {
        status: "SUCCEEDED",
        output: output as Prisma.InputJsonValue,
        completedAt: now,
      },
    });
    const control = step.actionType === "flow-control" && !step.zapRun.isTest;
    const event = control ? (step.input as { event: string }).event : undefined;
    if (event === "invoke" && output.waitingForChildren === true)
      return deferParent(tx, step, now);
    if (event === "each") await expandLoop(tx, step, Number(output.count), now);
    if (
      event === "catch" ||
      event === "filter" ||
      event === "if" ||
      event === "switch"
    ) {
      const steps = await tx.zapRunStep.findMany({
        where: { zapRunId: step.zapRunId },
        orderBy: { sortingOrder: "asc" },
        select: { actionType: true, input: true, sortingOrder: true },
      });
      const skip = skippedSteps(
        steps,
        steps.findIndex((s) => s.sortingOrder === step.sortingOrder),
        output,
      );
      if (skip.length)
        await tx.zapRunStep.updateMany({
          where: {
            zapRunId: step.zapRunId,
            sortingOrder: { in: skip.map((i) => steps[i]!.sortingOrder) },
            status: "PENDING",
          },
          data: { status: "SKIPPED", completedAt: now },
        });
    }
    const next = await tx.zapRunStep.findFirst({
      where: {
        zapRunId: step.zapRunId,
        sortingOrder: { gt: step.sortingOrder },
        status: "PENDING",
      },
      orderBy: { sortingOrder: "asc" },
      select: { id: true, sortingOrder: true },
    });
    if (next) {
      if (event === "approval") {
        await tx.zapRun.update({
          where: { id: step.zapRunId },
          data: { status: "WAITING_APPROVAL" },
        });
        await tx.zapRunOutbox.deleteMany({
          where: { zapRunId: step.zapRunId },
        });
        return;
      }
      if (event === "retry")
        await tx.zapRunStep.update({
          where: { id: next.id },
          data: { maxAttempts: Number(output.attempts) },
        });
      const availableAt =
        control && typeof output.resumeAt === "string"
          ? new Date(output.resumeAt)
          : now;
      if (availableAt > now)
        await tx.zapRunStep.update({
          where: { id: next.id },
          data: { nextAttemptAt: availableAt },
        });
      await tx.zapRunOutbox.upsert({
        where: { zapRunId: step.zapRunId },
        create: {
          zapRunId: step.zapRunId,
          stage: next.sortingOrder,
          availableAt,
        },
        update: { stage: next.sortingOrder, availableAt },
      });
    } else {
      await tx.zapRun.update({
        where: { id: step.zapRunId },
        data: { status: "SUCCEEDED", completedAt: now, lastError: null },
      });
    }
  });
}

export async function failStep(
  step: ClaimedStep,
  error: unknown,
  config: { WORKER_ID: string; RETRY_BASE_MS: number },
  logger: Pick<Logger, "warn" | "error">,
) {
  const now = new Date();
  const message = executionErrorMessage(error);
  const timedOut = message === "ACTION_TIMEOUT";
  const event = actionEvent(
    step.actionType,
    (step.input ?? {}) as Record<string, unknown>,
  );
  const unknownWrite =
    (error instanceof Error &&
      "code" in error &&
      ["PROVIDER_WRITE_UNCERTAIN", "GMAIL_WRITE_UNCERTAIN"].includes(
        String(error.code),
      )) ||
    (timedOut && event && !event.readOnly);
  const retry =
    !unknownWrite &&
    shouldRetry(step.attemptCount, step.maxAttempts) &&
    (!(error instanceof AIActionError) || error.retryable);
  const backoff = retryDelayMs(step.attemptCount, config.RETRY_BASE_MS);
  const nextAttemptAt = new Date(now.getTime() + backoff);
  await prisma.$transaction(async (tx) => {
    const released = await tx.zapRunStep.updateMany({
      where: {
        id: step.id,
        status: "RUNNING",
        leaseOwner: config.WORKER_ID,
        attemptCount: step.attemptCount,
      },
      data: {
        status: retry ? "RETRY_SCHEDULED" : "DEAD_LETTER",
        lastError: message,
        leaseOwner: null,
        leaseExpiresAt: null,
        nextAttemptAt,
        ...(!retry ? { completedAt: now } : {}),
      },
    });
    if (released.count !== 1) return;
    if (!retry && step.actionType === "ai")
      await settleJonaCredits(tx, step.id, false);
    await tx.zapRunAttempt.update({
      where: {
        zapRunStepId_attemptNumber: {
          zapRunStepId: step.id,
          attemptNumber: step.attemptCount,
        },
      },
      data: {
        status: timedOut ? "TIMED_OUT" : "FAILED",
        errorCode: timedOut ? "ACTION_TIMEOUT" : "ACTION_FAILED",
        errorMessage: message,
        ...(error instanceof AIActionError && error.details
          ? { output: error.details as Prisma.InputJsonValue }
          : {}),
        completedAt: now,
      },
    });
    if (
      !retry &&
      !unknownWrite &&
      !step.zapRun.isTest &&
      step.actionType !== "flow-control"
    ) {
      const next = await tx.zapRunStep.findFirst({
        where: {
          zapRunId: step.zapRunId,
          sortingOrder: { gt: step.sortingOrder },
        },
        orderBy: { sortingOrder: "asc" },
      });
      if (
        next?.status === "PENDING" &&
        next.actionType === "flow-control" &&
        (next.input as { event?: string })?.event === "catch"
      ) {
        await tx.zapRunStep.update({
          where: { id: step.id },
          data: { status: "FAILED" },
        });
        await tx.zapRun.update({
          where: { id: step.zapRunId },
          data: { status: "QUEUED" },
        });
        await tx.zapRunOutbox.upsert({
          where: { zapRunId: step.zapRunId },
          create: { zapRunId: step.zapRunId, stage: next.sortingOrder },
          update: { stage: next.sortingOrder, availableAt: now },
        });
        return;
      }
    }
    await tx.zapRun.update({
      where: { id: step.zapRunId },
      data: {
        status: retry ? "QUEUED" : "DEAD_LETTER",
        lastError: message,
        ...(!retry ? { completedAt: now } : {}),
      },
    });
    if (!retry && !step.zapRun.isTest) {
      await tx.runNotification.upsert({
        where: { zapRunId: step.zapRunId },
        create: {
          userId: step.zapRun.zap.userId,
          zapId: step.zapRun.zap.id,
          zapRunId: step.zapRunId,
          title: `Workflow failed: ${step.zapRun.zap.name}`,
          message: `Run ${step.zapRunId.slice(0, 8)} moved to dead letter after ${step.attemptCount} attempts.`,
        },
        update: {
          title: `Workflow failed: ${step.zapRun.zap.name}`,
          message: `Run ${step.zapRunId.slice(0, 8)} moved to dead letter after ${step.attemptCount} attempts.`,
          readAt: null,
        },
      });
    }
    if (retry) {
      await tx.zapRunOutbox.upsert({
        where: { zapRunId: step.zapRunId },
        create: {
          zapRunId: step.zapRunId,
          stage: step.sortingOrder,
          availableAt: nextAttemptAt,
        },
        update: { stage: step.sortingOrder, availableAt: nextAttemptAt },
      });
    }
  });
  logger[retry ? "warn" : "error"](
    {
      zapRunId: step.zapRunId,
      stage: step.sortingOrder,
      attempt: step.attemptCount,
      error: message,
    },
    retry
      ? "workflow step scheduled for retry"
      : "workflow step moved to dead letter",
  );
}
