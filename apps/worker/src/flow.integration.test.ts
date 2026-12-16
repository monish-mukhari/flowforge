import { callChildren } from "./child-workflows";
import { failStep } from "./step-outcome";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import prisma from "@repo/db/client";
import { queuedSteps } from "@repo/db/queued-steps";
import { claimStep } from "./step-lease";
import { completeStep } from "./step-outcome";

it.skipIf(process.env.FLOW_DB_TESTS !== "true")(
  "commits routing, skip states and scheduled wakeups atomically",
  async () => {
    const user = await prisma.user.create({
      data: {
        name: "Routing",
        email: randomUUID() + "@example.invalid",
        passwordHash: "fixture",
      },
    });
    try {
      const zap = await prisma.zap.create({
        data: { userId: user.id, triggerId: "webhook" },
      });
      const id = randomUUID();
      const actions = ["if", "wait", "else", "wait", "end"].map(
        (event, sortingOrder) => ({
          availableActionId: "flow-control",
          actionMetadata: { event },
          sortingOrder,
        }),
      );
      await prisma.zapRun.create({
        data: { id, zapId: zap.id, metadata: {}, ...queuedSteps(actions, id) },
      });
      const config = { WORKER_ID: "fixture", WORKER_LEASE_MS: 30000 };
      const complete = async (
        stage: number,
        output: Record<string, unknown>,
      ) => {
        const step = await claimStep(id, stage, config);
        expect(step).toBeTruthy();
        await completeStep(step!, output, config);
      };
      await complete(0, { matched: false });
      const outbox = () =>
        prisma.zapRunOutbox.findUniqueOrThrow({ where: { zapRunId: id } });
      expect((await outbox()).stage).toBe(2);
      expect(await claimStep(id, 1, config)).toBeNull();
      await complete(2, { path: "else" });
      const resumeAt = new Date(Date.now() + 60000);
      await complete(3, { resumeAt: resumeAt.toISOString() });
      expect(await outbox()).toMatchObject({ stage: 4, availableAt: resumeAt });
      expect(await claimStep(id, 4, config)).toBeNull();
      const second = randomUUID();
      const loop = [
        "each",
        "text-tools",
        "math",
        "end",
        "approval",
        "text-tools",
      ].map((event, sortingOrder) => ({
        availableActionId: ["math", "text-tools"].includes(event)
          ? event
          : "flow-control",
        actionMetadata: { event },
        sortingOrder,
      }));
      await prisma.zapRun.create({
        data: {
          id: second,
          zapId: zap.id,
          metadata: {},
          ...queuedSteps(loop, second),
        },
      });
      const head = await claimStep(second, 0, config);
      await completeStep(head!, { count: 2, items: ["A", "B"] }, config);
      const plan = await prisma.zapRunStep.findMany({
        where: { zapRunId: second },
        orderBy: { sortingOrder: "asc" },
      });
      expect(plan.map((s) => s.sourceOrder ?? s.sortingOrder)).toEqual([
        0, 1, 2, 1, 2, 3, 4, 5,
      ]);
      expect(plan.map((s) => s.iteration)).toEqual([
        null,
        0,
        0,
        1,
        1,
        null,
        null,
        null,
      ]);
      expect(await claimStep(second, 4, config)).toBeNull();
      for (let i = 1; i <= 6; i++) {
        const step = await claimStep(second, i, config);
        await completeStep(step!, {}, config);
      }
      expect(await claimStep(second, 7, config)).toBeNull();
      expect(
        await prisma.zapRun.findUnique({ where: { id: second } }),
      ).toMatchObject({ status: "WAITING_APPROVAL" });
    } finally {
      await prisma.user.delete({ where: { id: user.id } });
    }
  },
);

it.skipIf(process.env.FLOW_DB_TESTS !== "true")(
  "queues children once, joins results, handles terminal errors and enforces daily quotas",
  async () => {
    const user = await prisma.user.create({
      data: {
        name: "Parent",
        email: randomUUID() + "@example.invalid",
        passwordHash: "fixture",
      },
    });
    try {
      const config = {
        WORKER_ID: "fixture",
        WORKER_LEASE_MS: 30000,
        RETRY_BASE_MS: 10,
      };
      const parent = await prisma.zap.create({
        data: { userId: user.id, triggerId: "webhook" },
      });
      const targets: string[] = [];
      for (let n = 0; n < 2; n++) {
        const actions = [
          {
            sortingOrder: 0,
            availableActionId: "flow-control",
            actionMetadata: { event: "callable", parentId: parent.id },
          },
          {
            sortingOrder: 1,
            availableActionId: "flow-control",
            actionMetadata: { event: "return", payload: "{}" },
          },
        ];
        const child = await prisma.zap.create({
          data: {
            userId: user.id,
            triggerId: "webhook",
            status: "PUBLISHED",
            publishedVersion: 1,
            versions: { create: { version: 1, definition: { actions } } },
          },
        });
        targets.push(child.id);
      }
      const create = async (actions: Parameters<typeof queuedSteps>[0]) => {
        const id = randomUUID();
        await prisma.zapRun.create({
          data: {
            id,
            zapId: parent.id,
            metadata: {},
            ...queuedSteps(actions, id),
          },
        });
        return id;
      };
      const run = await create([
        {
          availableActionId: "flow-control",
          sortingOrder: 0,
          actionMetadata: { event: "invoke" },
        },
      ]);
      const step = (await claimStep(run, 0, config))!;
      const payload = { targets, input: { order: 2 } };
      await expect(callChildren(step, payload)).resolves.toEqual({
        waitingForChildren: true,
      });
      await callChildren(step, payload);
      const children = await prisma.zapRun.findMany({
        where: { zapId: { in: targets } },
      });
      expect(children).toHaveLength(2);
      for (const child of children) {
        await completeStep((await claimStep(child.id, 0, config))!, {}, config);
        await completeStep(
          (await claimStep(child.id, 1, config))!,
          { value: child.zapId },
          config,
        );
      }
      expect(await callChildren(step, payload)).toMatchObject({
        results: targets.map((value) => ({ value })),
      });
      const failed = await create([
        { availableActionId: "math", sortingOrder: 0 },
        {
          availableActionId: "flow-control",
          sortingOrder: 1,
          actionMetadata: { event: "catch" },
        },
        {
          availableActionId: "flow-control",
          sortingOrder: 2,
          actionMetadata: { event: "end" },
        },
      ]);
      await prisma.zapRunStep.updateMany({
        where: { zapRunId: failed },
        data: { maxAttempts: 1 },
      });
      const first = (await claimStep(failed, 0, config))!;
      await failStep(first, new Error("fixture"), config, {
        warn: () => {},
        error: () => {},
      });
      expect(await claimStep(failed, 1, config)).toBeTruthy();
      await prisma.zap.update({
        where: { id: parent.id },
        data: { dailyLimit: 1 },
      });
      const blocked = await create([
        { availableActionId: "math", sortingOrder: 0 },
      ]);
      expect(await claimStep(blocked, 0, config)).toBeNull();
      expect(
        (await prisma.zapRun.findUniqueOrThrow({ where: { id: blocked } }))
          .status,
      ).toBe("CANCELLED");
    } finally {
      await prisma.user.delete({ where: { id: user.id } });
    }
  },
);
