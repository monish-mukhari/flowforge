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
    select: { sortingOrder: true, output: true },
  });
  const runMetadata = {
    ...metadataSchema.parse(step.zapRun.metadata),
    steps: {
      ...(step.zapRun.isTest
        ? ((
            step.zapRun.testContext as {
              steps?: Record<string, unknown>;
            } | null
          )?.steps ?? {})
        : {}),
      ...Object.fromEntries(
        previous.map((item) => [item.sortingOrder, item.output ?? {}]),
      ),
    },
    last:
      previous.at(-1)?.output ??
      (step.zapRun.isTest
        ? ((step.zapRun.testContext as { last?: unknown } | null)?.last ?? {})
        : {}),
  };
  return dispatchAction(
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
}
