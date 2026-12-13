import { sheetsPreview } from "@repo/connectors/providers/google/sheets/trigger";
import { ProviderActionError } from "@repo/connectors/shared/http-client";
import { GmailError } from "@repo/connectors/providers/google/gmail/client";
import { Router } from "express";
import { aiActionSchema } from "@repo/ai/contract";
import { randomBytes, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import prisma from "@repo/db/client";
import { z } from "zod";
import { asyncRoute, HttpError } from "../../errors";
import { authMiddleware } from "../../middleware";
import { ZapIdSchema } from "../../types";
import { validateTriggerConfiguration } from "../../workflow-definition";
import { redactRun, redactRunData } from "../../run-redaction";
import { pollRecords } from "@repo/workflow/polling";
import { pollingAuthentication } from "@repo/db/polling-auth";
import { findOwnedWorkflow } from "./access";
import {
  checkedGmail,
  gmailClient,
  checkedSheets,
  sheetsToken,
} from "./trigger-accounts";
import { ensureAvailableConnectors } from "./availability";

export function registerWorkflowTests(router: Router) {
  router.post(
    "/trigger-test-draft",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const input = z
        .object({
          draftId: z.string().uuid(),
          name: z.string().trim().min(1).max(120).default("Untitled workflow"),
          triggerId: z.enum(["webhook", "polling", "gmail", "google-sheets"]),
          configuration: z.record(z.string(), z.unknown()),
        })
        .strict()
        .parse(req.body);
      const configuration = validateTriggerConfiguration(
        input.triggerId,
        input.configuration,
      );
      if (input.triggerId === "gmail")
        await checkedGmail(req.userId!, configuration.connectionId);
      if (input.triggerId === "google-sheets")
        await checkedSheets(req.userId!, configuration.connectionId);
      const workflow = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${input.draftId}))::text`;
        const existing = await tx.zap.findUnique({
          where: { id: input.draftId },
        });
        if (existing) {
          if (existing.userId !== req.userId! || existing.status !== "DRAFT")
            throw new HttpError(
              409,
              "DRAFT_UNAVAILABLE",
              "Create a new trigger test draft",
            );
          return existing;
        }
        const zap = await tx.zap.create({
          data: {
            id: input.draftId,
            userId: req.userId!,
            name: input.name,
            triggerId: "",
            webhookSecret: randomBytes(32).toString("base64url"),
          },
        });
        const trigger = await tx.trigger.create({
          data: {
            zapId: zap.id,
            triggerId: input.triggerId,
            metadata: configuration as Prisma.InputJsonValue,
          },
        });
        return tx.zap.update({
          where: { id: zap.id },
          data: { triggerId: trigger.id },
        });
      });
      res.status(201).json({ zapId: workflow.id });
    }),
  );

  router.post(
    "/:zapId/trigger-test-sessions",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { zapId } = ZapIdSchema.parse(req.params);
      const workflow = await findOwnedWorkflow(req.userId!, zapId, "EDITOR");
      if (workflow.status === "ARCHIVED")
        throw new HttpError(
          409,
          "WORKFLOW_ARCHIVED",
          "Archived workflows cannot be tested",
        );
      const input = z
        .object({
          requestId: z.string().uuid(),
          triggerId: z.enum(["webhook", "polling", "gmail", "google-sheets"]),
          configuration: z.record(z.string(), z.unknown()),
        })
        .strict()
        .parse(req.body);
      const configuration = validateTriggerConfiguration(
        input.triggerId,
        input.configuration,
      );
      if (input.triggerId === "gmail")
        await checkedGmail(workflow.userId, configuration.connectionId);
      if (input.triggerId === "google-sheets")
        await checkedSheets(workflow.userId, configuration.connectionId);
      // Validate connection ownership before creating a session or making a request.
      const authentication =
        input.triggerId === "polling"
          ? await pollingAuthentication(
              workflow.userId,
              configuration.connectionId,
            ).catch(() => {
              throw new HttpError(
                400,
                "POLL_AUTH_UNAVAILABLE",
                "Choose an available saved HTTP connection",
              );
            })
          : {};
      const result = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(${workflow.userId})::text`;
        const existing = await tx.triggerTestSession.findUnique({
          where: { id: input.requestId },
        });
        if (existing) {
          if (
            existing.zapId !== zapId ||
            existing.userId !== req.userId! ||
            existing.expiresAt <= new Date()
          )
            throw new HttpError(
              409,
              "TEST_SESSION_UNAVAILABLE",
              "Start a new trigger test",
            );
          return { session: existing, created: false };
        }
        const since = new Date(Date.now() - 86400000);
        if (
          (await tx.triggerTestSession.count({
            where: {
              zap: { userId: workflow.userId },
              createdAt: { gte: since },
            },
          })) >= 30
        )
          throw new HttpError(
            429,
            "TRIGGER_TEST_LIMIT",
            "This account has reached its daily limit of 30 trigger test sessions",
          );
        await tx.triggerTestSession.deleteMany({
          where: { zapId, createdAt: { lt: since } },
        });
        return {
          session: await tx.triggerTestSession.create({
            data: {
              id: input.requestId,
              zapId,
              userId: req.userId!,
              triggerId: input.triggerId,
              configuration: configuration as Prisma.InputJsonValue,
              expiresAt: new Date(Date.now() + 600000),
            },
          }),
          created: true,
        };
      });
      if (
        ["polling", "gmail", "google-sheets"].includes(input.triggerId) &&
        result.created
      ) {
        try {
          const records =
            input.triggerId === "gmail"
              ? (
                  await (
                    await gmailClient(
                      workflow.userId,
                      configuration.connectionId,
                    )
                  ).preview(configuration)
                ).map((item) => ({ record: item.data }))
              : input.triggerId === "google-sheets"
                ? (
                    await sheetsPreview(
                      await sheetsToken(
                        workflow.userId,
                        configuration.connectionId,
                      ),
                      configuration,
                      AbortSignal.timeout(120000),
                    )
                  ).map((item) => ({ record: item.data }))
                : await pollRecords(configuration, authentication);
          await prisma.testTriggerCapture.createMany({
            data: records.map(({ record }) => ({
              zapId,
              sessionId: result.session.id,
              payload: {
                ...record,
                ...(input.triggerId === "polling"
                  ? { poll: { body: JSON.stringify(record) } }
                  : {}),
              } as Prisma.InputJsonValue,
              expiresAt: result.session.expiresAt,
            })),
          });
        } catch (error) {
          if (error instanceof HttpError) throw error;
          throw new HttpError(
            400,
            input.triggerId === "gmail"
              ? "GMAIL_TEST_FAILED"
              : "POLL_TEST_FAILED",
            error instanceof GmailError ||
            error instanceof ProviderActionError ||
            (input.triggerId === "polling" && error instanceof Error)
              ? error.message
              : input.triggerId === "gmail"
                ? "Could not read Gmail samples. Check your connection and retry."
                : "Could not test the polling URL",
          );
        }
      }
      const captures = await prisma.testTriggerCapture.findMany({
        where: { sessionId: result.session.id },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 50,
      });
      res.setHeader("Cache-Control", "no-store");
      res.status(201).json({
        session: { id: result.session.id, expiresAt: result.session.expiresAt },
        webhookToken: workflow.webhookToken,
        requireSignature: workflow.requireSignature,
        captures: captures.map((capture) => ({
          ...capture,
          payload: redactRunData(capture.payload),
        })),
      });
    }),
  );

  router.get(
    "/:zapId/trigger-test-sessions/:sessionId",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { zapId } = ZapIdSchema.parse(req.params);
      const sessionId = z.string().uuid().parse(req.params.sessionId);
      await findOwnedWorkflow(req.userId!, zapId, "EDITOR");
      const session = await prisma.triggerTestSession.findFirst({
        where: { id: sessionId, zapId, expiresAt: { gt: new Date() } },
      });
      if (!session)
        throw new HttpError(
          410,
          "TEST_SESSION_EXPIRED",
          "Trigger test session expired. Start listening again.",
        );
      const captures = await prisma.testTriggerCapture.findMany({
        where: { sessionId, expiresAt: { gt: new Date() } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 50,
      });
      res.setHeader("Cache-Control", "no-store");
      res.json({
        captures: captures.map((capture) => ({
          ...capture,
          payload: redactRunData(capture.payload),
        })),
      });
    }),
  );

  router.post(
    "/:zapId/test-step",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { zapId } = ZapIdSchema.parse(req.params);
      const workflow = await findOwnedWorkflow(req.userId!, zapId, "EDITOR");
      const input = z
        .object({
          action: z
            .object({
              availableActionId: z.string().min(1),
              actionMetadata: z.record(z.string(), z.unknown()),
            })
            .strict(),
          actionIndex: z.number().int().min(0).max(24),
          sampleData: z.record(z.string(), z.unknown()),
          previousOutputs: z.record(z.string(), z.unknown()).default({}),
          liveConfirmed: z.literal(true),
          requestId: z.string().uuid(),
        })
        .strict()
        .parse(req.body);
      if (
        JSON.stringify(input.sampleData).length +
          JSON.stringify(input.previousOutputs).length >
        64000
      )
        throw new HttpError(
          400,
          "TEST_DATA_TOO_LARGE",
          "Keep test data under 64,000 characters",
        );
      if (!workflow.trigger)
        throw new HttpError(
          400,
          "TRIGGER_REQUIRED",
          "Configure a workflow trigger before testing",
        );
      await ensureAvailableConnectors(
        workflow.userId,
        workflow.trigger.triggerId,
        [input.action],
      );
      const previous = Object.fromEntries(
        Object.entries(input.previousOutputs).filter(
          ([key]) => /^\d+$/.test(key) && Number(key) < input.actionIndex,
        ),
      );
      const keys = Object.keys(previous)
        .map(Number)
        .sort((a, b) => a - b);
      const runId = randomUUID();
      const actionMetadata =
        input.action.availableActionId === "ai"
          ? aiActionSchema.parse(input.action.actionMetadata)
          : input.action.actionMetadata;
      const run = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(${workflow.userId})::text`;
        const existing = await tx.zapRun.findUnique({
          where: {
            zapId_idempotencyKey: {
              zapId,
              idempotencyKey: `step-test:${input.requestId}`,
            },
          },
          select: { id: true, status: true },
        });
        if (existing) return existing;
        const count = await tx.zapRun.count({
          where: {
            isTest: true,
            zap: { userId: workflow.userId },
            createdAt: { gte: new Date(Date.now() - 86400000) },
          },
        });
        if (count >= 30)
          throw new HttpError(
            429,
            "TEST_LIMIT_REACHED",
            "This account has reached its daily limit of 30 live step tests",
          );
        return tx.zapRun.upsert({
          where: {
            zapId_idempotencyKey: {
              zapId,
              idempotencyKey: `step-test:${input.requestId}`,
            },
          },
          create: {
            id: runId,
            zapId,
            isTest: true,
            idempotencyKey: `step-test:${input.requestId}`,
            metadata: input.sampleData as Prisma.InputJsonValue,
            testContext: {
              steps: previous,
              last: previous[String(keys.at(-1))] ?? {},
            } as Prisma.InputJsonValue,
            definitionSnapshot: {
              name: workflow.name,
              testActionIndex: input.actionIndex,
              actions: [
                {
                  ...input.action,
                  actionMetadata,
                  sortingOrder: 0,
                  connectorVersion: 1,
                },
              ],
            } as Prisma.InputJsonValue,
            steps: {
              create: {
                sortingOrder: 0,
                actionType: input.action.availableActionId,
                connectorVersion: 1,
                input: actionMetadata as Prisma.InputJsonValue,
                idempotencyKey: `${runId}:0`,
                maxAttempts: 1,
              },
            },
            zapRunOutbox: { create: { stage: 0 } },
          },
          update: {},
          select: { id: true, status: true },
        });
      });
      res.status(202).json({ run });
    }),
  );

  router.get(
    "/:zapId/test-step/:runId",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { zapId } = ZapIdSchema.parse(req.params);
      const runId = z.string().uuid().parse(req.params.runId);
      await findOwnedWorkflow(req.userId!, zapId, "EDITOR");
      const run = await prisma.zapRun.findFirst({
        where: { id: runId, zapId, isTest: true },
        include: { steps: { include: { attempts: true } } },
      });
      if (!run)
        throw new HttpError(404, "TEST_NOT_FOUND", "Step test not found");
      res.json({ run: redactRun(run) });
    }),
  );
}
