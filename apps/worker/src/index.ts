import "dotenv/config";
import { createServer } from "node:http";
import { hostname } from "node:os";
import { Kafka, type Consumer } from "kafkajs";
import prisma from "@repo/db/client";
import pino from "pino";
import { z } from "zod";
import { claimStep, renewLease, type ClaimedStep } from "./step-lease";
import { executeStep } from "./execute-step";
import { completeStep, failStep } from "./step-outcome";
import { createStepProcessor } from "./step-lifecycle";

const config = z
  .object({
    APP_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    DATABASE_URL: z.string().min(1),
    KAFKA_BROKERS: z.string().min(1),
    WORKER_ID: z.string().min(1).default(`${hostname()}-${process.pid}`),
    WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(4),
    WORKER_LEASE_MS: z.coerce
      .number()
      .int()
      .min(5_000)
      .max(300_000)
      .default(30_000),
    ACTION_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1_000)
      .max(300_000)
      .default(20_000),
    RETRY_BASE_MS: z.coerce.number().int().min(100).max(60_000).default(1_000),
    METRICS_PORT: z.coerce.number().int().min(1).max(65_535).default(3003),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
    CONNECTION_ENCRYPTION_KEY: z.string().min(32).optional(),
    SOLANA_WALLET_ENCRYPTION_KEY: z.string().min(32).optional(),
    SLACK_CLIENT_ID: z.string().optional(),
    SLACK_CLIENT_SECRET: z.string().optional(),
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    GITHUB_CLIENT_ID: z.string().optional(),
    GITHUB_CLIENT_SECRET: z.string().optional(),
    LINEAR_CLIENT_ID: z.string().optional(),
    LINEAR_CLIENT_SECRET: z.string().optional(),
    TODOIST_CLIENT_ID: z.string().optional(),
    TODOIST_CLIENT_SECRET: z.string().optional(),
    DISCORD_CLIENT_ID: z.string().optional(),
    DISCORD_CLIENT_SECRET: z.string().optional(),
  })
  .parse(process.env);
if (config.APP_ENV === "production" && !config.CONNECTION_ENCRYPTION_KEY)
  throw new Error("CONNECTION_ENCRYPTION_KEY is required in production");
if (config.APP_ENV === "production" && !config.SOLANA_WALLET_ENCRYPTION_KEY)
  throw new Error("SOLANA_WALLET_ENCRYPTION_KEY is required in production");
for (const [provider, clientId, clientSecret] of [
  ["Slack", config.SLACK_CLIENT_ID, config.SLACK_CLIENT_SECRET],
  ["Google", config.GOOGLE_CLIENT_ID, config.GOOGLE_CLIENT_SECRET],
  ["GitHub", config.GITHUB_CLIENT_ID, config.GITHUB_CLIENT_SECRET],
  ["Linear", config.LINEAR_CLIENT_ID, config.LINEAR_CLIENT_SECRET],
  ["Todoist", config.TODOIST_CLIENT_ID, config.TODOIST_CLIENT_SECRET],
  ["Discord", config.DISCORD_CLIENT_ID, config.DISCORD_CLIENT_SECRET],
] as const)
  if (Boolean(clientId) !== Boolean(clientSecret))
    throw new Error(
      `${provider} OAuth requires both a client ID and client secret`,
    );

const eventSchema = z
  .object({
    zapRunId: z.string().uuid(),
    stage: z.number().int().min(0).max(10_000),
  })
  .strict();
const logger = pino({
  level: config.LOG_LEVEL,
  redact: {
    paths: ["email", "body", "address", "metadata", "input", "output"],
    censor: "[REDACTED]",
  },
});
const kafka = new Kafka({
  clientId: "worker",
  brokers: config.KAFKA_BROKERS.split(",").map((value) => value.trim()),
});

let consumer: Consumer | undefined;
let shuttingDown = false;
let workerReady = false;

const processEvent = createStepProcessor<ClaimedStep>({
  claim: (runId, stage) => claimStep(runId, stage, config),
  renew: (step) => renewLease(step, config),
  execute: executeStep,
  complete: (step, output) => completeStep(step, output, config),
  fail: (step, error) => failStep(step, error, config, logger),
  leaseMs: config.WORKER_LEASE_MS,
  timeoutMs: config.ACTION_TIMEOUT_MS,
  logger,
});
function startHealthServer() {
  return createServer(async (req, res) => {
    if (!["/health", "/ready", "/metrics"].includes(req.url ?? "")) {
      res.writeHead(404).end();
      return;
    }
    if (req.url === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "ok", service: "worker" }));
      return;
    }
    try {
      const [queued, running, deadLetter, retryScheduled] = await Promise.all([
        prisma.zapRun.count({ where: { status: "QUEUED" } }),
        prisma.zapRun.count({ where: { status: "RUNNING" } }),
        prisma.zapRun.count({ where: { status: "DEAD_LETTER" } }),
        prisma.zapRunStep.count({ where: { status: "RETRY_SCHEDULED" } }),
      ]);
      const status = workerReady && !shuttingDown ? 200 : 503;
      res.writeHead(status, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          status: status === 200 ? "ready" : "unavailable",
          service: "worker",
          queue: { queued, running, retryScheduled, deadLetter },
        }),
      );
    } catch {
      res.writeHead(503, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "unavailable", service: "worker" }));
    }
  }).listen(config.METRICS_PORT, "0.0.0.0", () =>
    logger.info({ port: config.METRICS_PORT }, "worker health server started"),
  );
}

async function main() {
  const admin = kafka.admin();
  await admin.connect();
  await admin.createTopics({
    waitForLeaders: true,
    topics: [{ topic: "zap-events", numPartitions: 3, replicationFactor: 1 }],
  });
  await admin.disconnect();
  consumer = kafka.consumer({ groupId: "main-worker-3" });
  const healthServer = startHealthServer();
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    workerReady = false;
    logger.info({ signal }, "worker shutting down gracefully");
    healthServer.close();
    await consumer?.stop();
    await consumer?.disconnect();
    await prisma.$disconnect();
  };
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  process.once("SIGINT", () => void shutdown("SIGINT"));
  await consumer.connect();
  consumer.on(consumer.events.GROUP_JOIN, () => {
    workerReady = true;
  });
  consumer.on(consumer.events.DISCONNECT, () => {
    workerReady = false;
  });
  await consumer.subscribe({ topic: "zap-events", fromBeginning: true });
  logger.info(
    { workerId: config.WORKER_ID, concurrency: config.WORKER_CONCURRENCY },
    "worker started",
  );
  await consumer.run({
    autoCommit: false,
    partitionsConsumedConcurrently: config.WORKER_CONCURRENCY,
    eachMessage: async ({ topic, partition, message }) => {
      const raw = message.value?.toString();
      if (!raw) throw new Error("Queue message has no value");
      const { zapRunId, stage } = eventSchema.parse(JSON.parse(raw));
      await processEvent(zapRunId, stage);
      await consumer!.commitOffsets([
        { topic, partition, offset: String(Number(message.offset) + 1) },
      ]);
    },
  });
}

main().catch((error) => {
  logger.fatal({ err: error }, "worker stopped unexpectedly");
  process.exit(1);
});
