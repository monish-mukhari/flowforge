import prisma from "@repo/db/client";
import { accessibleOAuthToken } from "@repo/db/oauth-connection";
import {
  sheetsDelta,
  type SheetsCheckpoint,
} from "@repo/connectors/providers/google/sheets/trigger";
import { sheetsTriggerSchema } from "@repo/connectors/providers/google/sheets/trigger-definition";
import { ProviderActionError } from "@repo/connectors/shared/http-client";
import { createHash, randomUUID } from "node:crypto";
import type { Prisma, Zap, WorkflowVersion } from "@prisma/client";

/** The cursor advances in the same transaction as runs + outbox. A fenced lease
 * prevents an expired poller from committing after a replacement has claimed it. */
export async function runSheetsTrigger(
  zap: Zap,
  version: WorkflowVersion,
  tokenOverride?: string,
) {
  const state = await prisma.connectorTriggerState.findUnique({
    where: { versionId: version.id },
  });
  if (!state) return;
  const now = new Date(),
    leaseToken = randomUUID();
  const claimed = await prisma.connectorTriggerState.updateMany({
    where: {
      id: state.id,
      nextPollAt: { lte: now },
      OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lt: now } }],
    },
    data: { leaseToken, leaseExpiresAt: new Date(now.getTime() + 300000) },
  });
  if (!claimed.count) return;
  const ownedState = await prisma.connectorTriggerState.findFirst({
    where: { id: state.id, leaseToken },
  });
  if (!ownedState) return;
  const definition = version.definition as {
    trigger: { triggerMetadata: unknown };
    actions: Array<{
      availableActionId: string;
      sortingOrder: number;
      connectorVersion?: number;
      actionMetadata?: unknown;
    }>;
  };
  let intervalSeconds = 60;
  try {
    const configuration = sheetsTriggerSchema.parse(
      definition.trigger.triggerMetadata,
    );
    intervalSeconds = configuration.intervalSeconds;
    const token =
      tokenOverride ??
      (await accessibleOAuthToken(
        zap.userId,
        "google-sheets",
        configuration.connectionId,
      ));
    const result = await sheetsDelta(
      token,
      configuration,
      ownedState.checkpoint as unknown as SheetsCheckpoint,
      AbortSignal.timeout(120000),
    );
    await prisma.$transaction(
      async (tx) => {
        // Lock workflow first, matching publish/pause, then check both ownership fences.
        await tx.$queryRaw`SELECT "id" FROM "Zap" WHERE "id" = ${zap.id} FOR UPDATE`;
        const active = await tx.zap.findFirst({
          where: {
            id: zap.id,
            status: "PUBLISHED",
            publishedVersion: version.version,
          },
        });
        const owned = await tx.connectorTriggerState.updateMany({
          where: {
            id: state.id,
            leaseToken,
            leaseExpiresAt: { gt: new Date() },
          },
          data: { leaseExpiresAt: new Date(Date.now() + 300000) },
        });
        if (!owned.count) return;
        if (!active) {
          await tx.connectorTriggerState.update({
            where: { id: state.id },
            data: { leaseToken: null, leaseExpiresAt: null },
          });
          return;
        }
        for (const record of result.records) {
          const identity = createHash("sha256")
            .update(record.identity)
            .digest("hex");
          const key = `sheets:${zap.id}:${version.id}:${identity}`;
          if (
            await tx.zapRun.findUnique({
              where: {
                zapId_idempotencyKey: { zapId: zap.id, idempotencyKey: key },
              },
            })
          )
            continue;
          await tx.zapRun.create({
            data: {
              id: randomUUID(),
              zapId: zap.id,
              workflowVersionId: version.id,
              definitionSnapshot: version.definition as Prisma.InputJsonValue,
              metadata: {
                ...record.data,
                trigger: {
                  type: "google-sheets",
                  event: configuration.event,
                  firedAt: now.toISOString(),
                },
              } as Prisma.InputJsonValue,
              idempotencyKey: key,
              status: "QUEUED",
              steps: {
                create: definition.actions.map((action) => ({
                  sortingOrder: action.sortingOrder,
                  actionType: action.availableActionId,
                  connectorVersion: action.connectorVersion ?? 1,
                  input: (action.actionMetadata ?? {}) as Prisma.InputJsonValue,
                  idempotencyKey: `${key}:${action.sortingOrder}`,
                })),
              },
              zapRunOutbox: { create: { stage: 0 } },
            },
          });
        }
        await tx.connectorTriggerState.update({
          where: { id: state.id },
          data: {
            checkpoint: result.checkpoint as unknown as Prisma.InputJsonValue,
            nextPollAt: new Date(
              Date.now() +
                (result.checkpoint.pending?.length
                  ? 1000
                  : intervalSeconds * 1000),
            ),
            leaseToken: null,
            leaseExpiresAt: null,
            lastError: null,
          },
        });
      },
      { timeout: 20000 },
    );
  } catch (error) {
    await prisma.connectorTriggerState.updateMany({
      where: { id: state.id, leaseToken },
      data: {
        leaseToken: null,
        leaseExpiresAt: null,
        nextPollAt: new Date(Date.now() + intervalSeconds * 1000),
        lastError:
          error instanceof ProviderActionError
            ? error.message
            : "Google Sheets polling failed. Check the account connection and retry; the saved checkpoint has not advanced.",
      },
    });
  }
}
