import { AIActionError } from "@repo/ai/client";
import { z } from "zod";
import { parse } from "./parser";

export type ActionInput = {
  actionType: string;
  connectorVersion: number;
  actionMetadata: Record<string, unknown>;
  runMetadata: Record<string, unknown>;
  userId: number;
  workflowId?: string;
  idempotencyKey: string;
  signal?: AbortSignal;
};
export type ExecuteConnector = (
  input: ActionInput,
) => Promise<Record<string, unknown> | null>;

export const metadataSchema = z.record(z.string(), z.unknown());
export async function dispatchAction(
  step: ActionInput & { isTest: boolean },
  executeConnector: ExecuteConnector,
) {
  const { actionMetadata, runMetadata, signal } = step;
  if (step.actionType === "delay") {
    const delayMs = Math.min(
      300_000,
      Math.max(0, Number(actionMetadata.delayMs ?? 0)),
    );
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
    return { delayedMs: delayMs };
  }
  if (step.actionType === "transform") {
    const source =
      actionMetadata.input === undefined
        ? runMetadata
        : JSON.parse(parse(String(actionMetadata.input), runMetadata));
    const operation = String(actionMetadata.operation ?? "identity");
    if (operation === "json") return { value: source };
    if (operation === "pick") {
      const path = String(actionMetadata.path ?? "")
        .split(".")
        .filter(Boolean);
      let value: unknown = source;
      for (const key of path)
        value =
          value && typeof value === "object"
            ? (value as Record<string, unknown>)[key]
            : undefined;
      return { value };
    }
    if (operation === "set")
      return {
        value: {
          [String(actionMetadata.path ?? "value")]: actionMetadata.value,
        },
      };
    return { value: source };
  }
  if (step.actionType === "filter" || step.actionType === "branch") {
    const left =
      actionMetadata.input === undefined
        ? runMetadata
        : parse(String(actionMetadata.input), runMetadata);
    const right = actionMetadata.value;
    const operator = String(actionMetadata.operator ?? "equals");
    const matches =
      operator === "notEquals"
        ? left !== right
        : operator === "contains"
          ? String(left).includes(String(right))
          : left === right;
    return { matched: matches, branch: matches ? "true" : "false" };
  }
  if (step.actionType === "loop") {
    const items = JSON.parse(
      parse(String(actionMetadata.items ?? "[]"), runMetadata),
    ) as unknown;
    if (!Array.isArray(items))
      throw new Error("Loop items must be a JSON array");
    const nested = metadataSchema.parse(actionMetadata.action ?? {});
    if (nested.actionType === "ai")
      throw new AIActionError(
        "AI_LOOP_UNSUPPORTED: Add AI as a separate workflow step",
      );
    const results: unknown[] = [];
    for (const item of items) {
      results.push(
        await executeConnector({
          actionType: String(nested.actionType),
          connectorVersion: 1,
          actionMetadata:
            nested.actionMetadata && typeof nested.actionMetadata === "object"
              ? (nested.actionMetadata as Record<string, unknown>)
              : {},
          runMetadata: { ...runMetadata, item },
          userId: step.userId,
          idempotencyKey: `${step.idempotencyKey}:${results.length}`,
          signal,
        }),
      );
    }
    return { count: results.length, results };
  }
  const connectorResult = await executeConnector({
    actionType: step.actionType,
    connectorVersion: step.connectorVersion,
    actionMetadata,
    runMetadata,
    userId: step.userId,
    idempotencyKey: step.idempotencyKey,
    signal,
  });
  if (connectorResult)
    return step.isTest && step.actionType === "ai"
      ? { ...connectorResult, billing: { mode: "test", credits: 0 } }
      : connectorResult;
  throw new Error(`Unsupported action type: ${step.actionType}`);
}
