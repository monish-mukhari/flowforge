import { flowPaths } from "@repo/connectors/catalog";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { HttpError } from "./errors";
import { connectorContract } from "./connectors/registry";
import { aiActionSchema } from "@repo/ai/contract";
import { triggerConfig } from "@repo/connectors/triggers";

export function validateTriggerConfiguration(id: string, metadata: unknown) {
  try {
    return triggerConfig(id, metadata);
  } catch (error) {
    throw new HttpError(
      400,
      "INVALID_TRIGGER_CONFIGURATION",
      error instanceof Error
        ? error.message
        : "Configure the trigger event correctly",
    );
  }
}

export type WorkflowActionInput = {
  availableActionId: string;
  actionMetadata?: Record<string, unknown>;
};

export function validateConnectorConfiguration(actions: WorkflowActionInput[]) {
  if (actions.filter((action) => action.availableActionId === "ai").length > 5)
    throw new HttpError(
      400,
      "AI_RUN_BUDGET_EXCEEDED",
      "A workflow can contain at most 5 AI steps",
    );
  if (
    actions.some(
      (action) =>
        action.availableActionId === "loop" &&
        (action.actionMetadata?.action as { actionType?: string } | undefined)
          ?.actionType === "ai",
    )
  )
    throw new HttpError(
      400,
      "AI_LOOP_UNSUPPORTED",
      "Add AI as a separate workflow step",
    );
  const issues = actions.flatMap((action, index) => {
    const schema = connectorContract(action.availableActionId)?.schema;
    if (!schema) return [];
    const parsed = schema.safeParse(action.actionMetadata ?? {});
    return parsed.success
      ? []
      : parsed.error.issues.map((issue) => ({
          actionIndex: index,
          path: issue.path.join("."),
          message: issue.message,
        }));
  });
  if (issues.length)
    throw new HttpError(
      400,
      "INVALID_CONNECTOR_CONFIGURATION",
      "One or more workflow actions are not configured correctly",
      issues,
    );
}

type DefinitionSource = {
  name: string;
  description: string | null;
  trigger: { triggerId: string; metadata: Prisma.JsonValue } | null;
  actions: Array<{
    actionId: string;
    editor?: Prisma.JsonValue;
    metadata: Prisma.JsonValue;
    sortingOrder: number;
  }>;
};

export function createDefinitionSnapshot(workflow: DefinitionSource) {
  if (!workflow.actions.length)
    throw new HttpError(
      400,
      "WORKFLOW_ACTION_REQUIRED",
      "Add and configure an action before publishing this workflow",
    );
  if (!workflow.trigger)
    throw new HttpError(
      400,
      "WORKFLOW_TRIGGER_REQUIRED",
      "Workflow must have a trigger before it can be published",
    );
  // Publish an inert placeholder so later step references keep their positions.
  const executable = workflow.actions.map((action) => {
    if ((action.editor as { disabled?: boolean } | null)?.disabled !== true)
      return action;
    if (action.actionId === "flow-control")
      throw new HttpError(
        400,
        "FLOW_REQUIRED",
        "Flow control markers cannot be disabled.",
      );
    return {
      ...action,
      actionId: "flow-control",
      metadata: { event: "disabled" },
    };
  });
  try {
    flowPaths(
      executable.map((a) => ({
        actionType: a.actionId,
        input: a.metadata,
      })),
    );
  } catch (error) {
    throw new HttpError(
      400,
      "INVALID_FLOW",
      error instanceof Error ? error.message : "Check workflow paths.",
    );
  }
  validateConnectorConfiguration(
    executable.map((action) => ({
      availableActionId: action.actionId,
      actionMetadata: action.metadata as Record<string, unknown>,
    })),
  );
  return {
    name: workflow.name,
    description: workflow.description,
    trigger: {
      availableTriggerId: workflow.trigger.triggerId,
      triggerMetadata: validateTriggerConfiguration(
        workflow.trigger.triggerId,
        workflow.trigger.metadata,
      ) as Prisma.InputJsonValue,
    },
    actions: executable.map((action) => ({
      availableActionId: action.actionId,
      connectorVersion: connectorContract(action.actionId)?.version ?? 1,
      actionMetadata:
        action.actionId === "ai"
          ? aiActionSchema.parse(action.metadata)
          : action.metadata,
      sortingOrder: action.sortingOrder,
    })),
  } satisfies Prisma.InputJsonObject;
}

export function workflowActivationReadiness(workflow: DefinitionSource) {
  try {
    createDefinitionSnapshot(workflow);
    return { ready: true, reason: null };
  } catch (error) {
    if (!(error instanceof HttpError) && !(error instanceof z.ZodError))
      throw error;
    return {
      ready: false,
      reason:
        error instanceof HttpError
          ? error.message
          : "Complete the workflow configuration before turning it on",
    };
  }
}
