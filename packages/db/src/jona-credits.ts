import type { Prisma } from "@prisma/client";

export class JonaCreditError extends Error {}

export async function ensureJonaAccount(
  tx: Prisma.TransactionClient,
  userId: number,
) {
  // ON CONFLICT avoids granting starter credits twice under concurrent requests.
  await tx.$executeRaw`INSERT INTO "JonaCreditAccount" ("user_id") VALUES (${userId}) ON CONFLICT ("user_id") DO NOTHING`;
  return tx.jonaCreditAccount.findUniqueOrThrow({ where: { userId } });
}

export async function reserveJonaCredits(
  tx: Prisma.TransactionClient,
  input: {
    userId: number;
    stepId: string;
    runId: string;
    workflowId: string;
    tier: string;
    model: string;
    credits: number;
  },
) {
  if (!Number.isInteger(input.credits) || input.credits < 1)
    throw new JonaCreditError("Invalid Jona credit amount");
  await ensureJonaAccount(tx, input.userId);
  // Serialize account spending before checking the stable per-step reservation.
  await tx.$queryRaw`SELECT "user_id" FROM "JonaCreditAccount" WHERE "user_id" = ${input.userId} FOR UPDATE`;
  const existing = await tx.jonaCreditUsage.findUnique({
    where: { stepId: input.stepId },
  });
  if (existing) {
    if (existing.userId !== input.userId || existing.status === "REFUNDED")
      throw new JonaCreditError("Jona reservation is no longer active");
    return existing;
  }
  const spent = await tx.jonaCreditAccount.updateMany({
    where: { userId: input.userId, balance: { gte: input.credits } },
    data: { balance: { decrement: input.credits } },
  });
  if (!spent.count)
    throw new JonaCreditError(
      "JONA_INSUFFICIENT_CREDITS: Your Jona balance is too low for this step",
    );
  return tx.jonaCreditUsage.create({ data: input });
}

export async function settleJonaCredits(
  tx: Prisma.TransactionClient,
  stepId: string,
  success: boolean,
) {
  const usage = await tx.jonaCreditUsage.findUnique({ where: { stepId } });
  if (!usage) return;
  // Same account lock order as reservation avoids races with retry recovery.
  await tx.$queryRaw`SELECT "user_id" FROM "JonaCreditAccount" WHERE "user_id" = ${usage.userId} FOR UPDATE`;
  const changed = await tx.jonaCreditUsage.updateMany({
    where: { stepId, status: "RESERVED" },
    data: { status: success ? "CHARGED" : "REFUNDED" },
  });
  if (changed.count && !success)
    await tx.jonaCreditAccount.update({
      where: { userId: usage.userId },
      data: { balance: { increment: usage.credits } },
    });
}
