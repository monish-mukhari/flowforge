import { randomUUID } from "node:crypto";
import { it, expect, vi } from "vitest";
import prisma from "@repo/db/client";
import { maintainWorkflows } from "./maintenance";

it.skipIf(process.env.FLOW_DB_TESTS !== "true")(
  "purges old terminal run details once and retains deduplication keys and pending work",
  async () => {
    const user = await prisma.user.create({
      data: {
        name: "Retention fixture",
        email: randomUUID() + "@example.invalid",
        passwordHash: "not-a-password",
      },
    });
    vi.stubEnv("ALERT_FROM", "");
    try {
      const zap = await prisma.zap.create({
        data: { userId: user.id, triggerId: "webhook", retentionDays: 7 },
      });
      const old = new Date(Date.now() - 8 * 86400000);
      const idempotencyKey = randomUUID();
      const run = await prisma.zapRun.create({
        data: {
          zapId: zap.id,
          status: "SUCCEEDED",
          completedAt: old,
          idempotencyKey,
          metadata: { sensitive: true },
          steps: {
            create: {
              sortingOrder: 0,
              actionType: "email",
              input: {},
              idempotencyKey: randomUUID(),
            },
          },
        },
      });
      const pending = await prisma.zapRun.create({
        data: { zapId: zap.id, createdAt: old, metadata: { active: true } },
      });
      await maintainWorkflows();
      await maintainWorkflows();
      expect(
        await prisma.zapRun.findUnique({
          where: { id: run.id },
          include: { steps: true },
        }),
      ).toMatchObject({
        purgedAt: expect.any(Date),
        metadata: {},
        idempotencyKey,
        steps: [],
      });
      expect(
        await prisma.zapRun.findUnique({ where: { id: pending.id } }),
      ).toMatchObject({ purgedAt: null, metadata: { active: true } });
    } finally {
      vi.unstubAllEnvs();
      await prisma.user.delete({ where: { id: user.id } });
    }
  },
);
