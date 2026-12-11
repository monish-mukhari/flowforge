import type { PrismaClient } from "@prisma/client";
import { settleJonaCredits } from "./jona-credits";

/** Recover reservations left by a server crash after the bounded provider call. */
export async function expireWorkflowGenerations(db: PrismaClient) {
  const cutoff = new Date(Date.now() - 120_000);
  const stale = await db.workflowGeneration.findMany({
    where: { status: "PENDING", updatedAt: { lt: cutoff } },
    select: { id: true },
    take: 25,
  });
  for (const generation of stale)
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "WorkflowGeneration" WHERE "id" = ${generation.id} FOR UPDATE`;
      const changed = await tx.workflowGeneration.updateMany({
        where: {
          id: generation.id,
          status: "PENDING",
          updatedAt: { lt: cutoff },
        },
        data: { status: "FAILED", errorCode: "WORKFLOW_GENERATION_TIMEOUT" },
      });
      if (changed.count) await settleJonaCredits(tx, generation.id, false);
    });
}
