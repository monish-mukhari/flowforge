import type { Prisma } from "@prisma/client";
import type { ClaimedStep } from "./step-lease";

// The transaction that completes For each also materializes every item checkpoint.
// Negative positions are temporary, avoiding conflicts on the unique run/order index.
export async function expandLoop(
  tx: Prisma.TransactionClient,
  step: ClaimedStep,
  count: number,
  now: Date,
) {
  const zapRunId = step.zapRunId,
    start = step.sortingOrder;
  const tail = await tx.zapRunStep.findMany({
    where: { zapRunId, sortingOrder: { gt: start } },
    orderBy: { sortingOrder: "asc" },
    take: 11,
  });
  const size = tail.findIndex(
    (s) =>
      s.actionType === "flow-control" &&
      (s.input as { event: string }).event === "end",
  );
  if (size < 1 || !Number.isSafeInteger(count) || count < 0 || count > 50)
    throw new Error("Invalid loop plan.");
  const body = tail.slice(0, size);
  if (!count) {
    await tx.zapRunStep.updateMany({
      where: { zapRunId, sortingOrder: { gt: start, lte: start + size } },
      data: { status: "SKIPPED", completedAt: now },
    });
    return;
  }
  const delta = (count - 1) * size;
  if (delta) {
    await tx.$executeRaw`UPDATE "ZapRunStep" SET "source_order"=COALESCE("source_order","sorting_order"),"sorting_order"=-"sorting_order" WHERE "zap_run_id"=${zapRunId} AND "sorting_order">${start + size}`;
    await tx.$executeRaw`UPDATE "ZapRunStep" SET "sorting_order"=-"sorting_order"+${delta} WHERE "zap_run_id"=${zapRunId} AND "sorting_order"<0`;
  }
  await tx.zapRunStep.updateMany({
    where: { zapRunId, sortingOrder: { gt: start, lte: start + size } },
    data: { iteration: 0, loopOrder: start },
  });
  if (delta)
    await tx.zapRunStep.createMany({
      data: Array.from({ length: count - 1 }, (_, i) =>
        body.map((s) => ({
          zapRunId,
          iteration: i + 1,
          loopOrder: start,
          sourceOrder: s.sourceOrder ?? s.sortingOrder,
          sortingOrder: s.sortingOrder + size * (i + 1),
          actionType: s.actionType,
          connectorVersion: s.connectorVersion,
          input: s.input as Prisma.InputJsonValue,
          maxAttempts: s.maxAttempts,
          idempotencyKey:
            step.idempotencyKey + ":each:" + (i + 1) + ":" + s.sortingOrder,
        })),
      ).flat(),
    });
}
