import {
  accessibleOAuthConnection,
  accessibleOAuthToken,
} from "@repo/db/oauth-connection";
import {
  sheetsPreview,
  sheetsBaseline,
  type SheetsCheckpoint,
} from "@repo/connectors/providers/google/sheets/trigger";
import { ProviderActionError } from "@repo/connectors/shared/http-client";
import { actionEvent, missingScopes } from "@repo/connectors/catalog";
import {
  GmailClient,
  GmailError,
} from "@repo/connectors/providers/google/gmail/client";
import { gmailConnection, gmailAccessToken } from "@repo/db/gmail-connection";
import { Router } from "express";
import { aiActionSchema } from "@repo/ai/contract";
import { randomBytes, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import prisma from "@repo/db/client";
import { z } from "zod";
import { asyncRoute, HttpError } from "../errors";
import { authMiddleware } from "../middleware";
import {
  ZapCreateSchema,
  ZapIdSchema,
  ZapListQuerySchema,
  ZapReorderSchema,
  ZapUpdateSchema,
} from "../types";
import {
  createDefinitionSnapshot,
  workflowActivationReadiness,
  validateConnectorConfiguration,
  validateTriggerConfiguration,
  type WorkflowActionInput,
} from "../workflow-definition";
import { redactRun } from "../run-redaction";
import { calculateRunMetrics } from "../run-metrics";
import { pollRecords } from "@repo/workflow/polling";
import { pollingAuthentication } from "@repo/db/polling-auth";
import { redactRunData } from "../run-redaction";
import { templateDefinition } from "../workflow-template";
import { TemplateDetailsSchema } from "./templates";

async function checkedPollingAuthentication(
  userId: number,
  connectionId: unknown,
) {
  try {
    return await pollingAuthentication(userId, connectionId);
  } catch {
    throw new HttpError(
      400,
      "POLL_AUTH_UNAVAILABLE",
      "Choose an available saved HTTP connection",
    );
  }
}

async function checkedGmail(userId: number, connectionId: unknown) {
  try {
    return await gmailConnection(userId, connectionId);
  } catch {
    throw new HttpError(
      400,
      "GMAIL_CONNECTION_UNAVAILABLE",
      "Choose an available Gmail account in Setup",
    );
  }
}
async function gmailClient(userId: number, connectionId: unknown) {
  await checkedGmail(userId, connectionId);
  try {
    return new GmailClient(
      await gmailAccessToken(userId, connectionId),
      fetch,
      AbortSignal.timeout(120000),
    );
  } catch {
    throw new HttpError(
      400,
      "GMAIL_RECONNECT_REQUIRED",
      "Reconnect your Gmail account in Setup",
    );
  }
}
async function checkedSheets(userId: number, connectionId: unknown) {
  try {
    return await accessibleOAuthConnection(
      userId,
      "google-sheets",
      connectionId,
    );
  } catch {
    throw new HttpError(
      400,
      "SHEETS_CONNECTION_UNAVAILABLE",
      "Choose an available Google Sheets account in Setup",
    );
  }
}
async function sheetsToken(userId: number, connectionId: unknown) {
  await checkedSheets(userId, connectionId);
  try {
    return await accessibleOAuthToken(userId, "google-sheets", connectionId);
  } catch {
    throw new HttpError(
      400,
      "SHEETS_RECONNECT_REQUIRED",
      "Reconnect your Google Sheets account in Setup",
    );
  }
}
const router = Router();
const workflowInclude = {
  actions: { include: { type: true }, orderBy: { sortingOrder: "asc" } },
  trigger: { include: { type: true } },
  organization: { select: { id: true, name: true } },
  _count: { select: { versions: true } },
  connectorStates: {
    select: {
      versionId: true,
      version: { select: { version: true } },
      lastError: true,
      updatedAt: true,
    },
  },
  gmailStates: {
    select: {
      versionId: true,
      version: { select: { version: true } },
      lastError: true,
      updatedAt: true,
    },
  },
} satisfies Prisma.ZapInclude;

const runListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(10),
    status: z
      .enum(["QUEUED", "RUNNING", "SUCCEEDED", "FAILED", "DEAD_LETTER"])
      .optional(),
    workflowId: z.string().uuid().optional(),
    search: z.string().trim().max(120).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    sort: z.enum(["newest", "oldest"]).default("newest"),
  })
  .refine(({ from, to }) => !from || !to || from <= to, {
    message: "The start date must be before the end date",
    path: ["from"],
  });
const runParamsSchema = ZapIdSchema.extend({ runId: z.string().uuid() });
const notificationParamsSchema = z.object({
  notificationId: z.string().uuid(),
});
const notificationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
  unreadOnly: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .default("false"),
});
const replaySnapshotSchema = z.object({
  actions: z.array(
    z.object({
      availableActionId: z.string(),
      connectorVersion: z.number().int().min(1).default(1),
      actionMetadata: z.record(z.string(), z.unknown()),
      sortingOrder: z.number().int().min(0),
    }),
  ),
});

type RunListQuery = z.infer<typeof runListQuerySchema>;

function runDateFilter(query: RunListQuery): Prisma.DateTimeFilter | undefined {
  if (!query.from && !query.to) return undefined;
  return {
    ...(query.from ? { gte: query.from } : {}),
    ...(query.to ? { lte: query.to } : {}),
  };
}

function ownedRunWhere(
  userId: number,
  query: RunListQuery,
): Prisma.ZapRunWhereInput {
  const createdAt = runDateFilter(query);
  return {
    isTest: false,
    zap: {
      OR: [{ userId }, { organization: { members: { some: { userId } } } }],
      ...(query.workflowId ? { id: query.workflowId } : {}),
    },
    ...(query.status ? { status: query.status } : {}),
    ...(createdAt ? { createdAt } : {}),
    ...(query.search
      ? {
          OR: [
            { id: { contains: query.search, mode: "insensitive" } },
            { zap: { name: { contains: query.search, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
}

async function ensureAvailableConnectors(
  userId: number,
  triggerId: string,
  actions: WorkflowActionInput[],
) {
  const [trigger, availableActions] = await Promise.all([
    prisma.availableTrigger.findUnique({
      where: { id: triggerId },
      select: { id: true },
    }),
    prisma.availableAction.findMany({
      where: { id: { in: actions.map((action) => action.availableActionId) } },
      select: { id: true },
    }),
  ]);
  const requestedActionIds = new Set(
    actions.map((action) => action.availableActionId),
  );
  if (!trigger || availableActions.length !== requestedActionIds.size)
    throw new HttpError(
      400,
      "UNKNOWN_CONNECTOR",
      "Workflow contains an unavailable trigger or action",
    );
  validateConnectorConfiguration(actions);
  for (const action of actions) {
    if (action.availableActionId !== "ai") continue;
    const configuration = aiActionSchema.parse(action.actionMetadata ?? {});
    if (
      configuration.tier !== "byok" &&
      !(process.env.JONA_MANAGED_TIERS ?? "standard,prime,pro")
        .split(",")
        .includes(configuration.tier)
    )
      throw new HttpError(
        400,
        "JONA_TIER_UNAVAILABLE",
        "Managed capacity for this Jona tier is not enabled. Choose another tier or use your own key.",
      );
    if (
      configuration.tier !== "byok" &&
      !(process.env.JONA_MANAGED_PROVIDERS ?? "gemini")
        .split(",")
        .includes(configuration.provider)
    )
      throw new HttpError(
        400,
        "JONA_MODEL_UNAVAILABLE",
        "This managed Jona model is not currently enabled",
      );
  }
  const requestedConnections = actions.flatMap((action) => {
    const connectionId = action.actionMetadata?.connectionId;
    return typeof connectionId === "string"
      ? [{ id: connectionId, connectorKey: action.availableActionId }]
      : [];
  });
  if (requestedConnections.length) {
    const connections = await prisma.appConnection.findMany({
      where: {
        id: { in: requestedConnections.map((connection) => connection.id) },
        status: { not: "REVOKED" },
        OR: [{ userId }, { organization: { members: { some: { userId } } } }],
      },
      select: {
        id: true,
        connectorKey: true,
        externalAccountName: true,
        scopes: true,
      },
    });
    for (const action of actions) {
      const event = actionEvent(
        action.availableActionId,
        action.actionMetadata ?? {},
      );
      const connection = connections.find(
        (item) => item.id === action.actionMetadata?.connectionId,
      );
      if (
        event &&
        connection &&
        missingScopes(connection.scopes, event.scopes).length
      )
        throw new HttpError(
          400,
          "CONNECTION_PERMISSIONS_REQUIRED",
          `Reconnect ${action.availableActionId} in Setup to grant permission for ${event.label}`,
        );
    }
    const byId = new Map(
      connections.map((connection) => [connection.id, connection.connectorKey]),
    );
    const invalid = requestedConnections.some(
      (connection) => byId.get(connection.id) !== connection.connectorKey,
    );
    for (const action of actions.filter(
      (item) => item.availableActionId === "ai",
    )) {
      const configuration = aiActionSchema.parse(action.actionMetadata ?? {});
      if (
        configuration.tier === "byok" &&
        connections.find((item) => item.id === configuration.connectionId)
          ?.externalAccountName !== configuration.provider
      )
        throw new HttpError(
          400,
          "JONA_CONNECTION_MISMATCH",
          "Choose a key connection for the selected model provider",
        );
    }
    if (
      invalid ||
      connections.length !==
        new Set(requestedConnections.map((item) => item.id)).size
    )
      throw new HttpError(
        400,
        "INVALID_CONNECTION",
        "Workflow uses a missing, revoked, or incompatible connection",
      );
  }
}

type AccessRole = "OWNER" | "ADMIN" | "EDITOR" | "VIEWER";
const roleRank: Record<AccessRole, number> = {
  VIEWER: 0,
  EDITOR: 1,
  ADMIN: 2,
  OWNER: 3,
};

async function findOwnedWorkflow(
  userId: number,
  zapId: string,
  minimum: AccessRole = "EDITOR",
) {
  const workflow = await prisma.zap.findUnique({
    where: { id: zapId },
    include: workflowInclude,
  });
  if (!workflow)
    throw new HttpError(404, "WORKFLOW_NOT_FOUND", "Workflow not found");
  let accessRole: AccessRole | null =
    workflow.userId === userId ? "OWNER" : null;
  if (!accessRole && workflow.organizationId) {
    const member = await prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId: workflow.organizationId,
          userId,
        },
      },
      select: { role: true },
    });
    accessRole = member?.role ?? null;
  }
  if (!accessRole)
    throw new HttpError(404, "WORKFLOW_NOT_FOUND", "Workflow not found");
  if (roleRank[accessRole] < roleRank[minimum])
    throw new HttpError(
      403,
      "WORKFLOW_ROLE_REQUIRED",
      `${minimum.toLowerCase()} access is required for this workflow`,
    );
  return workflow;
}

async function workflowAccessRole(
  userId: number,
  workflow: { userId: number; organizationId: string | null },
): Promise<AccessRole> {
  if (workflow.userId === userId) return "OWNER";
  if (!workflow.organizationId) return "VIEWER";
  const member = await prisma.organizationMember.findUnique({
    where: {
      organizationId_userId: {
        organizationId: workflow.organizationId,
        userId,
      },
    },
    select: { role: true },
  });
  return member?.role ?? "VIEWER";
}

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
                  await gmailClient(workflow.userId, configuration.connectionId)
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
    if (!run) throw new HttpError(404, "TEST_NOT_FOUND", "Step test not found");
    res.json({ run: redactRun(run) });
  }),
);

router.post(
  "/",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const input = ZapCreateSchema.parse(req.body);
    validateTriggerConfiguration(
      input.availableTriggerId,
      input.triggerMetadata ?? {},
    );
    if (input.availableTriggerId === "google-sheets")
      await checkedSheets(userId, input.triggerMetadata?.connectionId);
    if (input.availableTriggerId === "gmail")
      await checkedGmail(userId, input.triggerMetadata?.connectionId);
    if (input.availableTriggerId === "polling")
      await checkedPollingAuthentication(
        userId,
        input.triggerMetadata?.connectionId,
      );
    await ensureAvailableConnectors(
      userId,
      input.availableTriggerId,
      input.actions,
    );
    const workflow = await prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const zap = await tx.zap.create({
          data: {
            userId,
            name: input.name,
            description: input.description,
            triggerId: "",
            webhookSecret: randomBytes(32).toString("base64url"),
            actions: {
              create: input.actions.map((action, sortingOrder) => ({
                actionId: action.availableActionId,
                sortingOrder,
                metadata: (action.actionMetadata ??
                  {}) as Prisma.InputJsonValue,
              })),
            },
          },
        });
        const trigger = await tx.trigger.create({
          data: {
            zapId: zap.id,
            triggerId: input.availableTriggerId,
            metadata: (input.triggerMetadata ?? {}) as Prisma.InputJsonValue,
          },
        });
        return tx.zap.update({
          where: { id: zap.id },
          data: { triggerId: trigger.id },
          include: workflowInclude,
        });
      },
    );
    return res.status(201).json({ zapId: workflow.id, zap: workflow });
  }),
);

router.get(
  "/",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const query = ZapListQuerySchema.parse(req.query);
    const where: Prisma.ZapWhereInput = {
      AND: [
        {
          OR: [{ userId }, { organization: { members: { some: { userId } } } }],
        },
        ...(query.search
          ? [
              {
                OR: [
                  {
                    name: {
                      contains: query.search,
                      mode: "insensitive" as const,
                    },
                  },
                  {
                    description: {
                      contains: query.search,
                      mode: "insensitive" as const,
                    },
                  },
                ],
              },
            ]
          : []),
      ],
      ...(query.status ? { status: query.status } : {}),
      ...(query.favorite === "true" ? { favorites: { some: { userId } } } : {}),
    };
    const [zaps, total, memberships] = await Promise.all([
      prisma.zap.findMany({
        where,
        include: {
          ...workflowInclude,
          favorites: { where: { userId }, select: { userId: true } },
        },
        orderBy: { updatedAt: "desc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.zap.count({ where }),
      prisma.organizationMember.findMany({
        where: { userId },
        select: { organizationId: true, role: true },
      }),
    ]);
    const roles = new Map(
      memberships.map((membership) => [
        membership.organizationId,
        membership.role,
      ]),
    );
    return res.json({
      zaps: zaps.map(({ favorites, ...zap }) => {
        const accessRole =
          zap.userId === userId
            ? "OWNER"
            : zap.organizationId
              ? roles.get(zap.organizationId)
              : "VIEWER";
        return {
          ...zap,
          webhookSecret:
            roleRank[accessRole ?? "VIEWER"] >= roleRank.ADMIN
              ? zap.webhookSecret
              : "",
          accessRole,
          isFavorite: favorites.length > 0,
          activation: workflowActivationReadiness(zap),
        };
      }),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    });
  }),
);

router.post(
  "/:zapId/template",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const { zapId } = ZapIdSchema.parse(req.params);
    const input = TemplateDetailsSchema.parse(req.body);
    const source = await findOwnedWorkflow(req.userId!, zapId, "VIEWER");
    const template = await prisma.workflowTemplate.create({
      data: {
        userId: req.userId!,
        name: input.name,
        description: input.description ?? null,
        definition: templateDefinition(source),
      },
    });
    res.status(201).json({ template });
  }),
);

router.get(
  "/:zapId/export",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const { zapId } = ZapIdSchema.parse(req.params);
    const workflow = await findOwnedWorkflow(req.userId!, zapId, "VIEWER");
    res.json({
      version: 1,
      workflow: {
        name: workflow.name,
        description: workflow.description,
        trigger: {
          id: workflow.trigger?.triggerId,
          metadata: workflow.trigger?.metadata ?? {},
        },
        actions: workflow.actions.map((action) => ({
          id: action.actionId,
          metadata: action.metadata,
        })),
      },
    });
  }),
);

router.put(
  "/:zapId/favorite",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const { zapId } = ZapIdSchema.parse(req.params);
    const { favorite } = z
      .object({ favorite: z.boolean() })
      .strict()
      .parse(req.body);
    await findOwnedWorkflow(userId, zapId, "VIEWER");
    if (favorite) {
      await prisma.workflowFavorite.upsert({
        where: { userId_zapId: { userId, zapId } },
        create: { userId, zapId },
        update: {},
      });
    } else {
      await prisma.workflowFavorite.deleteMany({ where: { userId, zapId } });
    }
    res.json({ isFavorite: favorite });
  }),
);

router.post(
  "/import",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const input = z
      .object({
        version: z.literal(1).default(1),
        workflow: z.object({
          name: z.string().trim().min(1).max(120),
          description: z.string().max(1000).nullable().optional(),
          trigger: z.object({
            id: z.string().min(1),
            metadata: z.record(z.string(), z.unknown()).default({}),
          }),
          actions: z
            .array(
              z.object({
                id: z.string().min(1),
                metadata: z.record(z.string(), z.unknown()).default({}),
              }),
            )
            .min(1)
            .max(25),
        }),
      })
      .parse(req.body);
    const createInput = {
      name: input.workflow.name,
      description: input.workflow.description,
      availableTriggerId: input.workflow.trigger.id,
      triggerMetadata: input.workflow.trigger.metadata,
      actions: input.workflow.actions.map((action) => ({
        availableActionId: action.id,
        actionMetadata: action.metadata,
      })),
    };
    await ensureAvailableConnectors(
      req.userId!,
      createInput.availableTriggerId,
      createInput.actions,
    );
    const workflow = await prisma.$transaction(async (tx) => {
      const zap = await tx.zap.create({
        data: {
          userId: req.userId!,
          name: createInput.name,
          status: "DRAFT",
          description: createInput.description,
          triggerId: "",
          webhookSecret: randomBytes(32).toString("base64url"),
          actions: {
            create: createInput.actions.map((action, sortingOrder) => ({
              actionId: action.availableActionId,
              sortingOrder,
              metadata: action.actionMetadata as Prisma.InputJsonValue,
            })),
          },
        },
      });
      await tx.trigger.create({
        data: {
          zapId: zap.id,
          triggerId: createInput.availableTriggerId,
          metadata: createInput.triggerMetadata as Prisma.InputJsonValue,
        },
      });
      return tx.zap.update({
        where: { id: zap.id },
        data: {
          triggerId: (
            await tx.trigger.findUniqueOrThrow({ where: { zapId: zap.id } })
          ).id,
        },
        include: workflowInclude,
      });
    });
    res.status(201).json({ zapId: workflow.id, zap: workflow });
  }),
);

router.patch(
  "/:zapId",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const { zapId } = ZapIdSchema.parse(req.params);
    const input = ZapUpdateSchema.parse(req.body);
    const current = await findOwnedWorkflow(userId, zapId);
    if (current.status === "ARCHIVED")
      throw new HttpError(
        409,
        "WORKFLOW_ARCHIVED",
        "Archived workflows cannot be edited",
      );
    // Metadata edits must also work for incomplete drafts.
    if (!input.availableTriggerId && !input.triggerMetadata && !input.actions) {
      const zap = await prisma.zap.update({
        where: { id: zapId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined
            ? { description: input.description }
            : {}),
          ...(input.requireSignature !== undefined
            ? { requireSignature: input.requireSignature }
            : {}),
        },
        include: workflowInclude,
      });
      return res.json({ zap });
    }
    const triggerId = input.availableTriggerId ?? current.trigger?.triggerId;
    if (!triggerId)
      throw new HttpError(
        400,
        "WORKFLOW_TRIGGER_REQUIRED",
        "Workflow must have a trigger",
      );
    const triggerConfiguration = validateTriggerConfiguration(
      triggerId,
      input.triggerMetadata ?? current.trigger?.metadata ?? {},
    );
    if (triggerId === "google-sheets")
      await checkedSheets(current.userId, triggerConfiguration.connectionId);
    if (triggerId === "gmail")
      await checkedGmail(current.userId, triggerConfiguration.connectionId);
    if (triggerId === "polling")
      await checkedPollingAuthentication(
        current.userId,
        triggerConfiguration.connectionId,
      );
    const actions =
      input.actions ??
      current.actions.map((action) => ({
        availableActionId: action.actionId,
        actionMetadata: action.metadata as Record<string, unknown>,
      }));
    await ensureAvailableConnectors(userId, triggerId, actions);
    const workflow = await prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        if (input.availableTriggerId || input.triggerMetadata) {
          await tx.trigger.update({
            where: { zapId },
            data: {
              ...(input.availableTriggerId
                ? { triggerId: input.availableTriggerId }
                : {}),
              ...(input.triggerMetadata
                ? {
                    metadata: input.triggerMetadata as Prisma.InputJsonValue,
                  }
                : {}),
            },
          });
        }
        if (input.actions) {
          await tx.action.deleteMany({ where: { zapId } });
          await tx.action.createMany({
            data: input.actions.map((action, sortingOrder) => ({
              zapId,
              actionId: action.availableActionId,
              sortingOrder,
              metadata: (action.actionMetadata ?? {}) as Prisma.InputJsonValue,
            })),
          });
        }
        return tx.zap.update({
          where: { id: zapId },
          data: {
            ...(input.name ? { name: input.name } : {}),
            ...(input.description !== undefined
              ? { description: input.description }
              : {}),
            ...(input.requireSignature !== undefined
              ? { requireSignature: input.requireSignature }
              : {}),
          },
          include: workflowInclude,
        });
      },
    );
    return res.json({ zap: workflow });
  }),
);

router.post(
  "/:zapId/share",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const { zapId } = ZapIdSchema.parse(req.params);
    const input = z
      .object({ organizationId: z.string().uuid() })
      .parse(req.body);
    const workflow = await findOwnedWorkflow(req.userId!, zapId, "ADMIN");
    const member = await prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId: input.organizationId,
          userId: req.userId!,
        },
      },
    });
    if (!member || !["OWNER", "ADMIN", "EDITOR"].includes(member.role))
      throw new HttpError(
        403,
        "ROLE_REQUIRED",
        "Editor access is required to share workflows",
      );
    const updated = await prisma.zap.update({
      where: { id: zapId },
      data: { organizationId: input.organizationId },
      include: workflowInclude,
    });
    await prisma.auditEvent.create({
      data: {
        organizationId: input.organizationId,
        actorId: req.userId!,
        action: "workflow.shared",
        resourceType: "zap",
        resourceId: zapId,
      },
    });
    res.json({ zap: updated });
  }),
);

router.post(
  "/:zapId/publish",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const { zapId } = ZapIdSchema.parse(req.params);
    const workflow = await findOwnedWorkflow(userId, zapId);
    const accessRole = await workflowAccessRole(userId, workflow);
    if (workflow.organizationId && accessRole === "EDITOR") {
      const approval = await prisma.publishApproval.findFirst({
        where: {
          organizationId: workflow.organizationId,
          zapId,
          status: "APPROVED",
          createdAt: { gte: workflow.updatedAt },
        },
        orderBy: { reviewedAt: "desc" },
      });
      if (!approval)
        throw new HttpError(
          409,
          "PUBLISH_APPROVAL_REQUIRED",
          "An owner or admin must approve this workflow before an editor can publish it",
        );
    }
    if (workflow.status === "ARCHIVED")
      throw new HttpError(
        409,
        "WORKFLOW_ARCHIVED",
        "Archived workflows cannot be published",
      );
    if (!workflow.trigger)
      throw new HttpError(
        400,
        "WORKFLOW_TRIGGER_REQUIRED",
        "Workflow must have a trigger before it can be published",
      );
    await ensureAvailableConnectors(
      userId,
      workflow.trigger.triggerId,
      workflow.actions.map((action) => ({
        availableActionId: action.actionId,
        actionMetadata: action.metadata as Record<string, unknown>,
      })),
    );
    const definition = createDefinitionSnapshot(workflow);
    if (workflow.trigger?.triggerId === "polling")
      await checkedPollingAuthentication(
        workflow.userId,
        (workflow.trigger.metadata as Record<string, unknown>)?.connectionId,
      );
    let sheetBaseline: SheetsCheckpoint | undefined;
    if (workflow.trigger.triggerId === "google-sheets") {
      try {
        sheetBaseline = await sheetsBaseline(
          await sheetsToken(
            workflow.userId,
            (workflow.trigger.metadata as Record<string, unknown>).connectionId,
          ),
          workflow.trigger.metadata,
          AbortSignal.timeout(120000),
        );
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(
          400,
          "SHEETS_BASELINE_FAILED",
          error instanceof ProviderActionError
            ? error.message
            : "Could not establish the Google Sheets trigger baseline.",
        );
      }
    }
    let gmailBaseline: Awaited<ReturnType<GmailClient["baseline"]>> | undefined;
    if (workflow.trigger.triggerId === "gmail") {
      try {
        gmailBaseline = await (
          await gmailClient(
            workflow.userId,
            (workflow.trigger.metadata as Record<string, unknown>).connectionId,
          )
        ).baseline();
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(
          400,
          "GMAIL_BASELINE_FAILED",
          error instanceof GmailError
            ? error.message
            : "Could not initialize Gmail polling. Reconnect the account and try again.",
        );
      }
    }
    const result = await prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const latest = await tx.workflowVersion.aggregate({
          where: { zapId },
          _max: { version: true },
        });
        const version = (latest._max.version ?? 0) + 1;
        const published = await tx.workflowVersion.create({
          data: { zapId, version, definition },
        });
        if (sheetBaseline)
          await tx.connectorTriggerState.create({
            data: {
              zapId,
              versionId: published.id,
              checkpoint: sheetBaseline as unknown as Prisma.InputJsonValue,
            },
          });
        if (gmailBaseline)
          await tx.gmailTriggerState.create({
            data: {
              zapId,
              versionId: published.id,
              checkpoint: gmailBaseline as unknown as Prisma.InputJsonValue,
            },
          });
        const zap = await tx.zap.update({
          where: { id: zapId },
          data: {
            status: "PUBLISHED",
            publishedVersion: version,
            publishedAt: published.publishedAt,
            pausedAt: null,
          },
          include: workflowInclude,
        });
        return { zap, version: published };
      },
      { isolationLevel: "Serializable" },
    );
    if (workflow.organizationId)
      await prisma.auditEvent.create({
        data: {
          organizationId: workflow.organizationId,
          actorId: userId,
          action: "workflow.published",
          resourceType: "zap",
          resourceId: zapId,
          metadata: { version: result.version.version },
        },
      });
    return res.status(201).json(result);
  }),
);

router.post(
  "/:zapId/pause",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const { zapId } = ZapIdSchema.parse(req.params);
    const workflow = await findOwnedWorkflow(userId, zapId);
    if (workflow.status !== "PUBLISHED")
      throw new HttpError(
        409,
        "INVALID_WORKFLOW_STATE",
        "Only published workflows can be paused",
      );
    const zap = await prisma.zap.update({
      where: { id: zapId },
      data: { status: "PAUSED", pausedAt: new Date() },
      include: workflowInclude,
    });
    return res.json({ zap });
  }),
);

router.post(
  "/:zapId/resume",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const { zapId } = ZapIdSchema.parse(req.params);
    const workflow = await findOwnedWorkflow(userId, zapId);
    if (workflow.status !== "PAUSED" || !workflow.publishedVersion)
      throw new HttpError(
        409,
        "INVALID_WORKFLOW_STATE",
        "Only paused published workflows can be resumed",
      );
    createDefinitionSnapshot(workflow);
    await ensureAvailableConnectors(
      userId,
      workflow.trigger!.triggerId,
      workflow.actions.map((action) => ({
        availableActionId: action.actionId,
        actionMetadata: action.metadata as Record<string, unknown>,
      })),
    );
    const triggerMetadata = workflow.trigger!.metadata as Record<
      string,
      unknown
    >;
    if (workflow.trigger!.triggerId === "polling")
      await checkedPollingAuthentication(
        workflow.userId,
        triggerMetadata.connectionId,
      );
    if (workflow.trigger!.triggerId === "gmail")
      await checkedGmail(workflow.userId, triggerMetadata.connectionId);
    if (workflow.trigger!.triggerId === "google-sheets")
      await checkedSheets(workflow.userId, triggerMetadata.connectionId);
    const zap = await prisma.zap.update({
      where: { id: zapId },
      data: { status: "PUBLISHED", pausedAt: null },
      include: workflowInclude,
    });
    return res.json({ zap });
  }),
);

router.post(
  "/:zapId/archive",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const { zapId } = ZapIdSchema.parse(req.params);
    await findOwnedWorkflow(userId, zapId, "ADMIN");
    const zap = await prisma.zap.update({
      where: { id: zapId },
      data: { status: "ARCHIVED", archivedAt: new Date(), pausedAt: null },
      include: workflowInclude,
    });
    return res.json({ zap });
  }),
);

router.post(
  "/:zapId/duplicate",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const { zapId } = ZapIdSchema.parse(req.params);
    const source = await findOwnedWorkflow(userId, zapId, "VIEWER");
    if (!source.trigger)
      throw new HttpError(
        409,
        "WORKFLOW_TRIGGER_REQUIRED",
        "Workflow has no trigger to duplicate",
      );
    const sourceTrigger = source.trigger;
    const duplicate = await prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const zap = await tx.zap.create({
          data: {
            userId,
            name: `${source.name} copy`.slice(0, 120),
            description: source.description,
            triggerId: "",
            webhookSecret: randomBytes(32).toString("base64url"),
            requireSignature: source.requireSignature,
            actions: {
              create: source.actions.map((action) => ({
                actionId: action.actionId,
                sortingOrder: action.sortingOrder,
                metadata: action.metadata as Prisma.InputJsonValue,
              })),
            },
          },
        });
        const trigger = await tx.trigger.create({
          data: {
            zapId: zap.id,
            triggerId: sourceTrigger.triggerId,
            metadata: sourceTrigger.metadata as Prisma.InputJsonValue,
          },
        });
        return tx.zap.update({
          where: { id: zap.id },
          data: { triggerId: trigger.id },
          include: workflowInclude,
        });
      },
    );
    return res.status(201).json({ zapId: duplicate.id, zap: duplicate });
  }),
);

router.put(
  "/:zapId/actions/order",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const { zapId } = ZapIdSchema.parse(req.params);
    const { actionIds } = ZapReorderSchema.parse(req.body);
    const workflow = await findOwnedWorkflow(userId, zapId);
    const existingIds = new Set(workflow.actions.map((action) => action.id));
    if (
      actionIds.length !== existingIds.size ||
      new Set(actionIds).size !== actionIds.length ||
      actionIds.some((id) => !existingIds.has(id))
    )
      throw new HttpError(
        400,
        "INVALID_ACTION_ORDER",
        "Action order must contain every workflow action exactly once",
      );
    await prisma.$transaction(
      actionIds.map((id, sortingOrder) =>
        prisma.action.update({ where: { id }, data: { sortingOrder } }),
      ),
    );
    const zap = await findOwnedWorkflow(userId, zapId);
    return res.json({ zap });
  }),
);

router.get(
  "/:zapId/versions",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const { zapId } = ZapIdSchema.parse(req.params);
    await findOwnedWorkflow(userId, zapId, "VIEWER");
    const versions = await prisma.workflowVersion.findMany({
      where: { zapId },
      orderBy: { version: "desc" },
    });
    return res.json({ versions });
  }),
);

router.get(
  "/:zapId/runs",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const { zapId } = ZapIdSchema.parse(req.params);
    const query = runListQuerySchema.parse(req.query);
    await findOwnedWorkflow(userId, zapId, "VIEWER");
    const createdAt = runDateFilter(query);
    const summaryWhere: Prisma.ZapRunWhereInput = {
      isTest: false,
      zapId,
      ...(createdAt ? { createdAt } : {}),
    };
    const where: Prisma.ZapRunWhereInput = {
      ...summaryWhere,
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? { id: { contains: query.search, mode: "insensitive" } }
        : {}),
    };
    const [runs, total, statusCounts] = await Promise.all([
      prisma.zapRun.findMany({
        where,
        orderBy: { createdAt: query.sort === "newest" ? "desc" : "asc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          steps: {
            orderBy: { sortingOrder: "asc" },
            include: { attempts: { orderBy: { attemptNumber: "asc" } } },
          },
          workflowVersion: { select: { version: true } },
        },
      }),
      prisma.zapRun.count({ where }),
      prisma.zapRun.groupBy({
        by: ["status"],
        where: summaryWhere,
        _count: { _all: true },
      }),
    ]);
    return res.json({
      runs: runs.map(redactRun),
      summary: Object.fromEntries(
        statusCounts.map((entry) => [entry.status, entry._count._all]),
      ),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    });
  }),
);

router.get(
  "/runs",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const query = runListQuerySchema.parse(req.query);
    const where = ownedRunWhere(userId, query);
    const summaryWhere = ownedRunWhere(userId, { ...query, status: undefined });
    const [runs, total, statusCounts] = await Promise.all([
      prisma.zapRun.findMany({
        where,
        orderBy: { createdAt: query.sort === "newest" ? "desc" : "asc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          zap: { select: { id: true, name: true } },
          steps: {
            orderBy: { sortingOrder: "asc" },
            include: { attempts: { orderBy: { attemptNumber: "asc" } } },
          },
          workflowVersion: { select: { version: true } },
        },
      }),
      prisma.zapRun.count({ where }),
      prisma.zapRun.groupBy({
        by: ["status"],
        where: summaryWhere,
        _count: { _all: true },
      }),
    ]);
    return res.json({
      runs: runs.map(redactRun),
      summary: Object.fromEntries(
        statusCounts.map((entry) => [entry.status, entry._count._all]),
      ),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    });
  }),
);

router.get(
  "/runs/metrics",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const query = runListQuerySchema.parse(req.query);
    const where = ownedRunWhere(userId, query);
    const [runs, retryingSteps, unreadNotifications] = await Promise.all([
      prisma.zapRun.findMany({
        where,
        select: { status: true, startedAt: true, completedAt: true },
      }),
      prisma.zapRunStep.count({
        where: { status: "RETRY_SCHEDULED", zapRun: where },
      }),
      prisma.runNotification.count({ where: { userId, readAt: null } }),
    ]);
    return res.json({
      metrics: {
        ...calculateRunMetrics(runs),
        retryingSteps,
        unreadNotifications,
      },
    });
  }),
);

router.get(
  "/notifications",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const query = notificationQuerySchema.parse(req.query);
    const where: Prisma.RunNotificationWhereInput = {
      userId,
      ...(query.unreadOnly ? { readAt: null } : {}),
    };
    const [notifications, total, unread] = await Promise.all([
      prisma.runNotification.findMany({
        where,
        include: {
          zap: { select: { id: true, name: true } },
          zapRun: { select: { id: true, status: true, createdAt: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.runNotification.count({ where }),
      prisma.runNotification.count({ where: { userId, readAt: null } }),
    ]);
    return res.json({
      notifications,
      unread,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    });
  }),
);

router.post(
  "/notifications/read-all",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const result = await prisma.runNotification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
    return res.json({ updated: result.count });
  }),
);

router.post(
  "/notifications/:notificationId/read",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const { notificationId } = notificationParamsSchema.parse(req.params);
    const notification = await prisma.runNotification.findFirst({
      where: { id: notificationId, userId },
      select: { id: true },
    });
    if (!notification)
      throw new HttpError(
        404,
        "NOTIFICATION_NOT_FOUND",
        "Notification not found",
      );
    await prisma.runNotification.update({
      where: { id: notificationId },
      data: { readAt: new Date() },
    });
    return res.status(204).send();
  }),
);

router.get(
  "/:zapId/runs/:runId",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const { zapId, runId } = runParamsSchema.parse(req.params);
    await findOwnedWorkflow(userId, zapId, "VIEWER");
    const run = await prisma.zapRun.findFirst({
      where: { id: runId, zapId },
      include: {
        steps: {
          orderBy: { sortingOrder: "asc" },
          include: { attempts: { orderBy: { attemptNumber: "asc" } } },
        },
        workflowVersion: { select: { version: true } },
      },
    });
    if (!run)
      throw new HttpError(404, "RUN_NOT_FOUND", "Workflow run not found");
    return res.json({ run: redactRun(run) });
  }),
);

router.post(
  "/:zapId/runs/:runId/replay",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const { zapId, runId } = runParamsSchema.parse(req.params);
    await findOwnedWorkflow(userId, zapId);
    const source = await prisma.zapRun.findFirst({
      where: { id: runId, zapId },
      include: { steps: { orderBy: { sortingOrder: "asc" } } },
    });
    if (!source)
      throw new HttpError(404, "RUN_NOT_FOUND", "Workflow run not found");
    if (source.isTest)
      throw new HttpError(
        409,
        "USE_STEP_TEST",
        "Use the editor to retest this action.",
      );
    if (!source.definitionSnapshot)
      throw new HttpError(
        409,
        "RUN_NOT_REPLAYABLE",
        "This run has no saved execution snapshot",
      );
    if (!["FAILED", "DEAD_LETTER"].includes(source.status))
      throw new HttpError(
        409,
        "RUN_NOT_FAILED",
        "Only failed or dead-letter runs can be replayed",
      );
    const snapshot = replaySnapshotSchema.parse(source.definitionSnapshot);
    const actions = source.steps.length
      ? source.steps.map((step) => ({
          sortingOrder: step.sortingOrder,
          actionType: step.actionType,
          connectorVersion: step.connectorVersion,
          input: step.input,
          maxAttempts: step.maxAttempts,
        }))
      : snapshot.actions.map((action) => ({
          sortingOrder: action.sortingOrder,
          actionType: action.availableActionId,
          connectorVersion: action.connectorVersion,
          input: action.actionMetadata as Prisma.InputJsonValue,
          maxAttempts: 3,
        }));
    const replayId = randomUUID();
    const replay = await prisma.zapRun.create({
      data: {
        id: replayId,
        zapId,
        workflowVersionId: source.workflowVersionId,
        definitionSnapshot: source.definitionSnapshot as Prisma.InputJsonValue,
        metadata: source.metadata as Prisma.InputJsonValue,
        replayOfId: source.id,
        steps: {
          create: actions.map((action) => ({
            sortingOrder: action.sortingOrder,
            actionType: action.actionType,
            connectorVersion: action.connectorVersion,
            input: action.input as Prisma.InputJsonValue,
            maxAttempts: action.maxAttempts,
            idempotencyKey: `${replayId}:${action.sortingOrder}`,
          })),
        },
        zapRunOutbox: { create: { stage: 0 } },
      },
      include: { steps: { orderBy: { sortingOrder: "asc" } } },
    });
    return res.status(202).json({ run: redactRun(replay) });
  }),
);

router.get(
  "/:zapId/test-captures/latest",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const { zapId } = ZapIdSchema.parse(req.params);
    await findOwnedWorkflow(userId, zapId, "VIEWER");
    const capture = await prisma.testTriggerCapture.findFirst({
      where: { zapId, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    });
    res.setHeader("Cache-Control", "no-store");
    return res.json({
      capture: capture
        ? { ...capture, payload: redactRunData(capture.payload) }
        : null,
    });
  }),
);

router.post(
  "/:zapId/webhook-secret/rotate",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const { zapId } = ZapIdSchema.parse(req.params);
    await findOwnedWorkflow(userId, zapId, "ADMIN");
    const zap = await prisma.zap.update({
      where: { id: zapId },
      data: { webhookSecret: randomBytes(32).toString("base64url") },
      include: workflowInclude,
    });
    return res.json({ zap });
  }),
);

router.delete(
  "/:zapId",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const { zapId } = ZapIdSchema.parse(req.params);
    await findOwnedWorkflow(userId, zapId, "ADMIN");
    await prisma.zap.delete({ where: { id: zapId } });
    return res.status(204).send();
  }),
);

router.get(
  "/:zapId",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const userId = req.userId!;
    const { zapId } = ZapIdSchema.parse(req.params);
    const zap = await findOwnedWorkflow(userId, zapId, "VIEWER");
    const accessRole = await workflowAccessRole(userId, zap);
    return res.json({
      zap: {
        ...zap,
        webhookSecret:
          roleRank[accessRole] >= roleRank.ADMIN ? zap.webhookSecret : "",
        accessRole,
      },
    });
  }),
);

export const zapRouter = router;
