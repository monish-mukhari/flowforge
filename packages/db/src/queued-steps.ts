import type { Prisma } from "@prisma/client";

export type SnapshotAction = {
  availableActionId: string;
  sortingOrder: number;
  connectorVersion?: number;
  actionMetadata?: unknown;
};

/** Persist steps and the initial outbox entry in the caller's run transaction.
 * Webhooks use a run ID as the prefix. Pollers use their stable event key. */
export function queuedSteps(
  actions: readonly SnapshotAction[],
  prefix: string,
) {
  return {
    status: "QUEUED",
    steps: {
      create: actions.map((action) => ({
        sortingOrder: action.sortingOrder,
        actionType: action.availableActionId,
        connectorVersion: action.connectorVersion ?? 1,
        input: (action.actionMetadata ?? {}) as Prisma.InputJsonValue,
        idempotencyKey: `${prefix}:${action.sortingOrder}`,
      })),
    },
    zapRunOutbox: { create: { stage: 0 } },
  } satisfies Pick<
    Prisma.ZapRunCreateInput,
    "status" | "steps" | "zapRunOutbox"
  >;
}
