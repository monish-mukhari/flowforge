import prisma from "@repo/db/client";
import { Prisma } from "@prisma/client";
import nodemailer from "nodemailer";

async function purgeHistory() {
  const expired = await prisma.$queryRaw<{ id: string }[]>`
 SELECT r.id FROM "ZapRun" r JOIN "Zap" z ON z.id=r.zap_id
 WHERE z."retentionDays" IS NOT NULL AND r."purgedAt" IS NULL
 AND r.status IN ('SUCCEEDED','FAILED','DEAD_LETTER','CANCELLED')
 AND r.completed_at < (NOW() AT TIME ZONE 'UTC') - z."retentionDays" * INTERVAL '1 day'
 ORDER BY r.completed_at LIMIT 100`;
  if (!expired.length) return;
  const ids = { in: expired.map((run) => run.id) };
  // Keep the run identity for deduplication and aggregate reporting.
  await prisma.$transaction([
    prisma.zapRunStep.deleteMany({ where: { zapRunId: ids } }),
    prisma.runNotification.deleteMany({ where: { zapRunId: ids } }),
    prisma.zapRun.updateMany({
      where: { id: ids },
      data: {
        purgedAt: new Date(),
        metadata: {},
        lastError: null,
        definitionSnapshot: Prisma.DbNull,
        testContext: Prisma.DbNull,
      },
    }),
  ]);
}

async function notifyFailures() {
  const from = process.env.ALERT_FROM;
  if (!from || !process.env.SMTP_ENDPOINT) return;
  const port = Number(process.env.SMTP_PORT || 587);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_ENDPOINT,
    port,
    secure: port === 465,
    connectionTimeout: 8000,
    socketTimeout: 12000,
    auth: process.env.SMTP_USERNAME
      ? { user: process.env.SMTP_USERNAME, pass: process.env.SMTP_PASSWORD }
      : undefined,
  });
  const runs = await prisma.zapRun.findMany({
    where: {
      zap: { notifyFailures: true, user: { emailVerifiedAt: { not: null } } },
      status: { in: ["FAILED", "DEAD_LETTER"] },
      alertSentAt: null,
      isTest: false,
      completedAt: { gt: new Date(Date.now() - 86400000) },
    },
    select: {
      id: true,
      zap: { select: { name: true, user: { select: { email: true } } } },
    },
    take: 10,
  });
  for (const run of runs) {
    const claim = await prisma.zapRun.updateMany({
      where: { id: run.id, alertSentAt: null },
      data: { alertSentAt: new Date() },
    });
    if (!claim.count) continue;
    try {
      await transport.sendMail({
        from,
        to: run.zap.user.email,
        subject: "FlowForge workflow failed",
        text:
          "Workflow " +
          run.zap.name +
          " failed. Review run " +
          run.id +
          " in Run history.",
      });
    } catch (error) {
      await prisma.zapRun.update({
        where: { id: run.id },
        data: { alertSentAt: null },
      });
      throw error;
    }
  }
}
export async function maintainWorkflows() {
  await prisma.dataStoreEntry.deleteMany({
    where: { expiresAt: { lte: new Date() } },
  });
  await purgeHistory();
  await notifyFailures();
}
