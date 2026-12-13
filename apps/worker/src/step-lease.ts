import prisma from "@repo/db/client";

export async function claimStep(
  zapRunId: string,
  stage: number,
  config: LeaseConfig,
) {
  const now = new Date();
  const claimed = await prisma.zapRunStep.updateMany({
    where: {
      zapRunId,
      sortingOrder: stage,
      status: { in: ["PENDING", "RETRY_SCHEDULED"] },
      nextAttemptAt: { lte: now },
      OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lt: now } }],
    },
    data: {
      status: "RUNNING",
      leaseOwner: config.WORKER_ID,
      leaseExpiresAt: new Date(now.getTime() + config.WORKER_LEASE_MS),
      attemptCount: { increment: 1 },
      startedAt: now,
    },
  });
  if (claimed.count !== 1) return null;
  const step = await prisma.zapRunStep.findUnique({
    where: { zapRunId_sortingOrder: { zapRunId, sortingOrder: stage } },
    include: {
      zapRun: {
        select: {
          metadata: true,
          status: true,
          startedAt: true,
          isTest: true,
          testContext: true,
          zap: { select: { id: true, userId: true, name: true } },
        },
      },
    },
  });
  if (!step) return null;
  await prisma.$transaction([
    prisma.zapRunAttempt.create({
      data: {
        zapRunStepId: step.id,
        attemptNumber: step.attemptCount,
        workerId: config.WORKER_ID,
      },
    }),
    prisma.zapRun.update({
      where: { id: zapRunId },
      data: {
        status: "RUNNING",
        startedAt: step.zapRun.startedAt ? undefined : now,
        completedAt: null,
      },
    }),
  ]);
  return step;
}

type LeaseConfig = { WORKER_ID: string; WORKER_LEASE_MS: number };
export type ClaimedStep = NonNullable<Awaited<ReturnType<typeof claimStep>>>;
export async function renewLease(
  step: Pick<ClaimedStep, "id" | "attemptCount">,
  config: LeaseConfig,
) {
  await prisma.zapRunStep.updateMany({
    where: {
      id: step.id,
      status: "RUNNING",
      leaseOwner: config.WORKER_ID,
      attemptCount: step.attemptCount,
    },
    data: { leaseExpiresAt: new Date(Date.now() + config.WORKER_LEASE_MS) },
  });
}
