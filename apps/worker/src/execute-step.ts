import { callChildren } from "./child-workflows";
import prisma from "@repo/db/client";
import { dispatchAction, metadataSchema } from "./dispatch-action";
import { executeConnectorAction } from "./connector-executors";
import { AIActionError } from "@repo/ai/client";
import { AI_MAX_CALLS_PER_RUN } from "@repo/ai/contract";
import { aiActionSchema, jonaCredits } from "@repo/ai/contract";
import { JonaCreditError, reserveJonaCredits } from "@repo/db/jona-credits";
import { type ClaimedStep } from "./step-lease";

export async function executeStep(step: ClaimedStep, signal: AbortSignal) {
  const actionMetadata = metadataSchema.parse(step.input);
  if (step.actionType === "ai") {
    const attempts = await prisma.zapRunStep.aggregate({
      where: { zapRunId: step.zapRunId, actionType: "ai" },
      _sum: { attemptCount: true },
    });
    // Include the current claim and attempts whose provider billing is unknown.
    if ((attempts._sum.attemptCount ?? 0) > AI_MAX_CALLS_PER_RUN)
      throw new AIActionError(
        "AI_RUN_BUDGET_EXCEEDED: Maximum 5 AI attempts per run",
      );
    const configuration = aiActionSchema.parse(actionMetadata);
    try {
      if (!step.zapRun.isTest)
        await prisma.$transaction((tx) =>
          reserveJonaCredits(tx, {
            userId: step.zapRun.zap.userId,
            stepId: step.id,
            runId: step.zapRunId,
            workflowId: step.zapRun.zap.id,
            tier: configuration.tier,
            model: configuration.model,
            credits: jonaCredits(configuration.tier),
          }),
        );
    } catch (error) {
      if (error instanceof JonaCreditError)
        throw new AIActionError(error.message);
      throw error;
    }
  }
  const previous = await prisma.zapRunStep.findMany({
    where: { zapRunId: step.zapRunId, status: "SUCCEEDED" },
    orderBy: { sortingOrder: "asc" },
    select: {
      sortingOrder: true,
      sourceOrder: true,
      loopOrder: true,
      iteration: true,
      output: true,
    },
  });
  const visible = previous.filter(
    (s) =>
      step.loopOrder === null ||
      s.loopOrder !== step.loopOrder ||
      s.iteration === step.iteration,
  );
  const loop =
    step.loopOrder === null
      ? undefined
      : (previous.find((s) => s.sortingOrder === step.loopOrder)?.output as
          | { items: unknown[] }
          | undefined);
  if (step.loopOrder !== null && !loop) throw new Error("Missing loop input.");
  const runMetadata = {
    ...metadataSchema.parse(step.zapRun.metadata),
    ...(loop
      ? { item: loop.items[step.iteration!], itemIndex: step.iteration }
      : {}),
    steps: {
      ...(step.zapRun.isTest
        ? ((
            step.zapRun.testContext as {
              steps?: Record<string, unknown>;
            } | null
          )?.steps ?? {})
        : {}),
      ...Object.fromEntries(
        visible.map((item) => [
          item.sourceOrder ?? item.sortingOrder,
          item.output ?? {},
        ]),
      ),
    },
    last:
      visible.at(-1)?.output ??
      (step.zapRun.isTest
        ? ((step.zapRun.testContext as { last?: unknown } | null)?.last ?? {})
        : {}),
  };
  if (
    step.actionType === "flow-control" &&
    actionMetadata.event === "catch" &&
    !step.zapRun.isTest
  ) {
    const previousStep = await prisma.zapRunStep.findFirst({
      where: {
        zapRunId: step.zapRunId,
        sortingOrder: { lt: step.sortingOrder },
      },
      orderBy: { sortingOrder: "desc" },
      select: { status: true },
    });
    Object.assign(runMetadata, {
      previousFailed: previousStep?.status === "FAILED",
    });
  }
  const output = await dispatchAction(
    {
      actionType: step.actionType,
      connectorVersion: step.connectorVersion,
      actionMetadata,
      runMetadata,
      userId: step.zapRun.zap.userId,
      workflowId: step.zapRun.zap.id,
      idempotencyKey: step.idempotencyKey,
      signal,
      isTest: step.zapRun.isTest,
    },
    executeConnectorAction,
  );
  if (
    step.actionType === "flow-control" &&
    actionMetadata.event === "invoke" &&
    !step.zapRun.isTest
  )
    return callChildren(step, output);
  return output;
}
