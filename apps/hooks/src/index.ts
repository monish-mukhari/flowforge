import { queuedSteps } from "@repo/db/queued-steps";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import express, {
  type ErrorRequestHandler,
  type Request,
  type RequestHandler,
} from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import pino from "pino";
import pinoHttp from "pino-http";
import { z, ZodError } from "zod";
import prisma from "@repo/db/client";
import { triggerConfig, webhookRecords } from "@repo/workflow/triggers";
import type { Prisma } from "@prisma/client";

const environment = z
  .object({
    APP_ENV: z.enum(["development", "test", "production"]).optional(),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    DATABASE_URL: z.string().min(1),
    WEBHOOK_BODY_LIMIT: z
      .string()
      .regex(/^\d+(kb|mb)$/i)
      .default("256kb"),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
  })
  .parse(process.env);

const logger = pino({
  level: environment.LOG_LEVEL,
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "req.body",
      "token",
    ],
    censor: "[REDACTED]",
  },
});
const routeParams = z.object({
  zapId: z.string().uuid(),
  token: z.string().uuid(),
});
const idempotencyHeader = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[\x21-\x7E]+$/);
const signatureHeader = z.string().regex(/^sha256=[a-f0-9]{64}$/i);
const executionSnapshotSchema = z.object({
  actions: z
    .array(
      z.object({
        availableActionId: z.string().min(1),
        connectorVersion: z.number().int().min(1).default(1),
        actionMetadata: z.record(z.string(), z.unknown()),
        sortingOrder: z.number().int().min(0),
      }),
    )
    .min(1),
});

declare global {
  namespace Express {
    interface Request {
      rawBody?: Buffer;
    }
  }
}

export const app = express();
app.disable("x-powered-by");
app.use(
  pinoHttp({
    logger,
    serializers: {
      req: (req) => ({
        id: req.id,
        method: req.method,
        url: String(req.url ?? "")
          .split("?")[0]
          ?.replace(/(\/hooks\/(?:catch|test)\/[^/]+\/)[^/]+/, "$1[REDACTED]"),
      }),
    },
    genReqId: (req) =>
      typeof req.headers["x-request-id"] === "string"
        ? req.headers["x-request-id"].slice(0, 128)
        : randomUUID(),
  }),
);
app.use((req, res, next) => {
  res.setHeader("x-request-id", String(req.id));
  next();
});
app.use(helmet());
app.use(
  express.raw({ limit: environment.WEBHOOK_BODY_LIMIT, type: () => true }),
);
app.use(
  rateLimit({
    windowMs: 60_000,
    limit: 60,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  }),
);

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "hooks" });
});

app.get("/ready", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ready", service: "hooks" });
  } catch {
    res.status(503).json({ status: "unavailable", service: "hooks" });
  }
});

function sendWebhookError(
  res: Parameters<RequestHandler>[1],
  requestId: unknown,
  status: number,
  code: string,
  message: string,
) {
  res.status(status).json({ error: { code, message }, requestId });
}

function hasValidSignature(
  rawBody: Buffer,
  secret: string,
  suppliedHeader: string | undefined,
) {
  if (!suppliedHeader) return false;
  const supplied = signatureHeader.safeParse(suppliedHeader);
  if (!supplied.success) return false;
  const expected = `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied.data);
  return (
    expectedBuffer.length === suppliedBuffer.length &&
    timingSafeEqual(expectedBuffer, suppliedBuffer)
  );
}

function signatureBytes(req: Request): Buffer {
  if (req.method === "GET") {
    const index = req.originalUrl.indexOf("?");
    return Buffer.from(
      index < 0 ? "" : req.originalUrl.slice(index + 1),
      "utf8",
    );
  }
  return Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
}

const webhookHandler: RequestHandler = (req, res, next) => {
  void (async () => {
    const { zapId, token } = routeParams.parse(req.params);
    const header = req.header("idempotency-key");
    const idempotencyKey = header ? idempotencyHeader.parse(header) : undefined;
    const zap = await prisma.zap.findFirst({
      where: { id: zapId, webhookToken: token },
      select: {
        id: true,
        status: true,
        publishedVersion: true,
        webhookSecret: true,
        requireSignature: true,
        trigger: true,
      },
    });
    if (!zap) {
      res.status(404).json({
        error: {
          code: "WEBHOOK_NOT_FOUND",
          message: "Webhook workflow not found",
        },
        requestId: req.id,
      });
      return;
    }
    if (zap.status !== "PUBLISHED" || !zap.publishedVersion) {
      sendWebhookError(
        res,
        req.id,
        409,
        zap.status === "PAUSED" ? "WORKFLOW_PAUSED" : "WORKFLOW_NOT_PUBLISHED",
        zap.status === "PAUSED"
          ? "Workflow is paused"
          : "Workflow is not published",
      );
      return;
    }
    if (
      zap.requireSignature &&
      !hasValidSignature(
        signatureBytes(req),
        zap.webhookSecret,
        req.header("x-flowforge-signature"),
      )
    ) {
      sendWebhookError(
        res,
        req.id,
        401,
        "INVALID_WEBHOOK_SIGNATURE",
        "Webhook signature is missing or invalid",
      );
      return;
    }
    const version = await prisma.workflowVersion.findUnique({
      where: {
        zapId_version: { zapId, version: zap.publishedVersion },
      },
    });
    if (!version) throw new Error("Published workflow version was not found");
    const snapshot = executionSnapshotSchema.parse(version.definition);
    const definition = version.definition as {
      trigger?: { availableTriggerId?: string; triggerMetadata?: unknown };
    };
    const triggerId = definition.trigger?.availableTriggerId ?? "webhook";
    if (triggerId !== "webhook") {
      sendWebhookError(
        res,
        req.id,
        409,
        "NOT_A_WEBHOOK_TRIGGER",
        "This workflow does not receive webhook requests",
      );
      return;
    }
    const configuration = triggerConfig(
      triggerId,
      definition.trigger?.triggerMetadata ?? {},
    );
    let records;
    try {
      records = webhookRecords({
        config: configuration,
        method: req.method,
        body: Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0),
        headers: req.headers,
        query: req.query,
      });
    } catch (error) {
      sendWebhookError(
        res,
        req.id,
        400,
        "INVALID_TRIGGER_PAYLOAD",
        error instanceof SyntaxError
          ? "Send valid JSON or select Catch Raw Hook"
          : error instanceof Error
            ? error.message
            : "Invalid trigger payload",
      );
      return;
    }
    let duplicate = false;
    const runIds: string[] = [];
    try {
      await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        await tx.$queryRaw`SELECT "id" FROM "Zap" WHERE "id" = ${zapId} FOR UPDATE`;
        if (
          idempotencyKey &&
          (await tx.zapRun.findUnique({
            where: { zapId_idempotencyKey: { zapId, idempotencyKey } },
          }))
        ) {
          duplicate = true;
          return;
        }
        for (const [index, body] of records.entries()) {
          const runId = randomUUID();
          const recordKey = idempotencyKey
            ? index
              ? `${idempotencyKey}:record:${index}`
              : idempotencyKey
            : undefined;
          await tx.zapRun.create({
            data: {
              id: runId,
              zapId,
              metadata: body as Prisma.InputJsonValue,
              idempotencyKey: recordKey,
              workflowVersionId: version.id,
              definitionSnapshot: version.definition as Prisma.InputJsonValue,
              ...queuedSteps(snapshot.actions, runId),
            },
          });
          runIds.push(runId);
        }
      });
    } catch (error: unknown) {
      if (idempotencyKey && (error as { code?: string })?.code === "P2002")
        duplicate = true;
      else throw error;
    }
    if (
      !duplicate &&
      runIds.length === 1 &&
      snapshot.actions.some(
        (a) =>
          a.availableActionId === "flow-control" &&
          a.actionMetadata.event === "respond",
      )
    ) {
      const deadline = Date.now() + 8000;
      while (!res.destroyed && Date.now() < deadline) {
        const response = await prisma.zapRunStep.findFirst({
          where: {
            zapRunId: runIds[0]!,
            actionType: "flow-control",
            status: "SUCCEEDED",
            input: { path: ["event"], equals: "respond" },
          },
          select: { output: true },
          orderBy: { sortingOrder: "asc" },
        });
        if (response) {
          res
            .set("Cache-Control", "no-store")
            .status(200)
            .json((response.output as { value?: unknown })?.value ?? null);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      if (res.destroyed) return;
    }
    res.status(duplicate ? 200 : 202).json({
      message: duplicate ? "Webhook already accepted" : "Webhook accepted",
      duplicate,
      ...(!duplicate
        ? { runId: runIds[0], runIds, recordCount: records.length }
        : {}),
    });
  })().catch(next);
};
app
  .route("/hooks/catch/:zapId/:token")
  .head((_req, res) => {
    res.setHeader("Allow", "GET, POST, PUT");
    res.status(405).end();
  })
  .get(webhookHandler)
  .post(webhookHandler)
  .put(webhookHandler);

const testWebhookHandler: RequestHandler = (req, res, next) => {
  void (async () => {
    const { zapId, token } = routeParams.parse(req.params);
    const zap = await prisma.zap.findFirst({
      where: { id: zapId, webhookToken: token, status: { not: "ARCHIVED" } },
      select: {
        id: true,
        webhookSecret: true,
        requireSignature: true,
        trigger: true,
      },
    });
    if (!zap) {
      sendWebhookError(
        res,
        req.id,
        404,
        "WEBHOOK_NOT_FOUND",
        "Webhook workflow not found",
      );
      return;
    }
    if (
      zap.requireSignature &&
      !hasValidSignature(
        signatureBytes(req),
        zap.webhookSecret,
        req.header("x-flowforge-signature"),
      )
    ) {
      sendWebhookError(
        res,
        req.id,
        401,
        "INVALID_WEBHOOK_SIGNATURE",
        "Webhook signature is missing or invalid",
      );
      return;
    }
    const sessionId =
      req.query.session === undefined
        ? undefined
        : z.string().uuid().parse(req.query.session);
    const session = sessionId
      ? await prisma.triggerTestSession.findFirst({
          where: { id: sessionId, zapId, expiresAt: { gt: new Date() } },
        })
      : null;
    if (sessionId && !session) {
      sendWebhookError(
        res,
        req.id,
        410,
        "TEST_SESSION_EXPIRED",
        "Trigger test session expired. Start listening again in the builder.",
      );
      return;
    }
    const triggerId = session?.triggerId ?? zap.trigger?.triggerId ?? "webhook";
    if (triggerId !== "webhook") {
      sendWebhookError(
        res,
        req.id,
        409,
        "NOT_A_WEBHOOK_TRIGGER",
        "Use Test trigger in the builder to test a polling trigger",
      );
      return;
    }
    const configuration = triggerConfig(
      triggerId,
      session?.configuration ?? zap.trigger?.metadata ?? {},
    );
    const { session: _session, ...payloadQuery } = req.query;
    let records;
    try {
      records = webhookRecords({
        config: configuration,
        method: req.method,
        body: Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0),
        headers: req.headers,
        query: payloadQuery,
      });
    } catch (error) {
      sendWebhookError(
        res,
        req.id,
        400,
        "INVALID_TRIGGER_PAYLOAD",
        error instanceof SyntaxError
          ? "Send valid JSON or select Catch Raw Hook"
          : error instanceof Error
            ? error.message
            : "Invalid trigger payload",
      );
      return;
    }
    const captureIds = await prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await tx.$queryRaw`SELECT "id" FROM "Zap" WHERE "id" = ${zapId} FOR UPDATE`;
        await tx.testTriggerCapture.deleteMany({
          where: { zapId, expiresAt: { lt: new Date() } },
        });
        const ids: string[] = [];
        for (const record of records) {
          const capture = await tx.testTriggerCapture.create({
            data: {
              zapId,
              sessionId,
              payload: record as Prisma.InputJsonValue,
              expiresAt: new Date(Date.now() + 60 * 60_000),
            },
          });
          ids.push(capture.id);
        }
        const excess = await tx.testTriggerCapture.findMany({
          where: { zapId },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: 100,
          select: { id: true },
        });
        if (excess.length)
          await tx.testTriggerCapture.deleteMany({
            where: { id: { in: excess.map((item) => item.id) } },
          });
        return ids;
      },
    );
    res.status(202).json({
      message: "Test payload captured",
      captureId: captureIds[0],
      captureIds,
      recordCount: records.length,
    });
  })().catch(next);
};
app
  .route("/hooks/test/:zapId/:token")
  .head((_req, res) => {
    res.setHeader("Allow", "GET, POST, PUT");
    res.status(405).end();
  })
  .get(testWebhookHandler)
  .post(testWebhookHandler)
  .put(testWebhookHandler);

const missingRoute: RequestHandler = (_req, res) => {
  res
    .status(404)
    .json({ error: { code: "NOT_FOUND", message: "Resource not found" } });
};
app.use(missingRoute);
const handleError: ErrorRequestHandler = (error: unknown, req, res, _next) => {
  if (error instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed",
        details: error.flatten(),
      },
      requestId: req.id,
    });
    return;
  }
  if ((error as { type?: string })?.type === "entity.too.large") {
    res.status(413).json({
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: "Webhook payload exceeds the configured limit",
      },
      requestId: req.id,
    });
    return;
  }
  logger.error(
    {
      requestId: req.id,
      errorName: error instanceof Error ? error.name : "WebhookError",
      code: (error as { code?: string })?.code,
    },
    "webhook request failed",
  );
  res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "An unexpected error occurred",
    },
    requestId: req.id,
  });
};
app.use(handleError);

if (process.env.NODE_ENV !== "test")
  app.listen(environment.PORT, () =>
    logger.info({ port: environment.PORT }, "hooks service started"),
  );
