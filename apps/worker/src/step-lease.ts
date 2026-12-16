import prisma from "@repo/db/client";

export async function claimStep(
  zapRunId: string,
  stage: number,
  config: LeaseConfig,
) {
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<
      { id: string }[]
    >`SELECT "id" FROM "ZapRun" WHERE "id"=${zapRunId} AND "status" IN ('QUEUED','RUNNING') FOR UPDATE`;
    if (!locked.length) return null;
    const first = await tx.zapRunStep.findFirst({
      where: {
        zapRunId,
        status: { in: ["RUNNING", "PENDING", "RETRY_SCHEDULED"] },
      },
      orderBy: { sortingOrder: "asc" },
      select: { sortingOrder: true },
    });
    if (first?.sortingOrder !== stage) return null;
    const now = new Date();
    const claimed = await tx.zapRunStep.updateMany({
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
    const step = await tx.zapRunStep.findUnique({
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
    if (!step.zapRun.startedAt && !step.zapRun.isTest) {
      // Lock only workflows with an enabled budget, serializing admission across workers.
      const limits = await tx.$queryRaw<
        { dailyLimit: number }[]
      >`SELECT "dailyLimit" FROM "Zap" WHERE id=${step.zapRun.zap.id} AND "dailyLimit" IS NOT NULL FOR UPDATE`;
      if (limits[0]) {
        const day = new Date(now);
        day.setUTCHours(0, 0, 0, 0);
        const count = await tx.zapRun.count({
          where: {
            zapId: step.zapRun.zap.id,
            isTest: false,
            startedAt: { gte: day },
          },
        });
        if (count >= limits[0].dailyLimit) {
          await tx.zapRunStep.updateMany({
            where: { zapRunId, status: { in: ["PENDING", "RUNNING"] } },
            data: {
              status: "SKIPPED",
              completedAt: now,
              leaseOwner: null,
              leaseExpiresAt: null,
            },
          });
          await tx.zapRun.update({
            where: { id: zapRunId },
            data: {
              status: "CANCELLED",
              completedAt: now,
              lastError: "Daily workflow run limit reached.",
            },
          });
          return null;
        }
      }
    }
    await tx.zapRunAttempt.create({
      data: {
        zapRunStepId: step.id,
        attemptNumber: step.attemptCount,
        workerId: config.WORKER_ID,
      },
    });
    await tx.zapRun.update({
      where: { id: zapRunId },
      data: {
        status: "RUNNING",
        startedAt: step.zapRun.startedAt ? undefined : now,
        completedAt: null,
      },
    });
    return step;
  });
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
