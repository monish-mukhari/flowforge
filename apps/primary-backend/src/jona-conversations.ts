import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { connectorDefinition } from "@repo/connectors/catalog";
import type {
  ProposalStep,
  WorkflowBuilderCatalog,
} from "@repo/ai/workflow-plan";
import { HttpError } from "./errors";
import { planStepMetadata, validateWorkflowProposal } from "./workflow-builder";

export const chatWorkflowInclude = {
  trigger: true,
  actions: { orderBy: { sortingOrder: "asc" as const } },
};
type Workflow = Prisma.ZapGetPayload<{ include: typeof chatWorkflowInclude }>;
export function workflowFingerprint(workflow: Workflow) {
  return createHash("sha256").update(JSON.stringify(workflow)).digest("hex");
}
export function assertChatDraft(workflow: Workflow | null, userId: number) {
  if (!workflow || workflow.userId !== userId || workflow.organizationId)
    throw new HttpError(
      409,
      "CHAT_DRAFT_UNAVAILABLE",
      "This workflow was deleted or shared. Start a new chat to create a private draft.",
    );
  if (workflow.status !== "DRAFT" || workflow.publishedVersion !== null)
    throw new HttpError(
      409,
      "CHAT_DRAFT_PUBLISHED",
      "This workflow has been published. Start a new chat to create another unpublished workflow.",
    );
}

/** Only catalog fields enter model context; never include account credentials. */
export function workflowContext(
  workflow: Workflow,
  catalog: WorkflowBuilderCatalog,
) {
  function step(
    id: string,
    raw: Prisma.JsonValue,
    trigger: boolean,
  ): ProposalStep {
    const metadata =
      raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const event = typeof metadata.event === "string" ? metadata.event : null;
    const entry = (trigger ? catalog.triggers : catalog.actions).find(
      (item) => item.id === id,
    );
    if (!entry)
      throw new HttpError(
        409,
        "CHAT_UNSUPPORTED_STEPS",
        "This workflow now contains steps Jona cannot edit. Continue in the workflow builder.",
      );
    const selected = entry.events.find((item) => item.value === event);
    const allowed = new Set(
      [
        ...entry.fields,
        ...(selected && "fields" in selected
          ? (selected.fields as { key: string }[])
          : []),
      ].map((item) => item.key),
    );
    const definition = connectorDefinition(id);
    const resourceKeys = new Set(
      [
        ...(definition?.fields ?? []),
        ...(definition?.actions?.find((item) => item.value === event)?.fields ??
          []),
      ]
        .filter((item) => "resource" in item && item.resource)
        .map((item) => item.key),
    );
    return {
      id,
      event,
      purpose: entry.name,
      fields: Object.entries(metadata)
        .filter(
          ([key, value]) =>
            allowed.has(key) &&
            !resourceKeys.has(key) &&
            key !== "headers" &&
            typeof value === "string",
        )
        .map(([key, value]) => ({ key, value: value as string })),
    };
  }
  if (!workflow.trigger)
    throw new HttpError(
      409,
      "CHAT_DRAFT_UNAVAILABLE",
      "This workflow no longer has a trigger. Continue in the workflow builder.",
    );
  return validateWorkflowProposal(
    {
      name: workflow.name,
      description: workflow.description ?? "",
      trigger: step(
        workflow.trigger.triggerId,
        workflow.trigger.metadata,
        true,
      ),
      actions: workflow.actions.map((action) =>
        step(action.actionId, action.metadata, false),
      ),
      assumptions: [],
      questions: [],
      unsupported: [],
    },
    catalog,
  );
}

/** Keep existing account selections only for the same connector and event. */
export function withExistingAccount(
  step: ProposalStep,
  prior?: { id: string; metadata: Prisma.JsonValue },
) {
  const next: Record<string, string> = planStepMetadata(step);
  const metadata = prior?.metadata;
  if (
    !prior ||
    prior.id !== step.id ||
    !metadata ||
    typeof metadata !== "object" ||
    Array.isArray(metadata) ||
    (metadata.event ?? null) !== step.event
  )
    return next;
  const definition = connectorDefinition(step.id);
  const fields = [
    ...(definition?.fields ?? []),
    ...(definition?.actions?.find((item) => item.value === step.event)
      ?.fields ?? []),
  ];
  const keys = new Set([
    "connectionId",
    ...(definition?.accountFields ?? []),
    ...fields
      .filter((field) => "resource" in field && field.resource)
      .map((field) => field.key),
  ]);
  for (const key of keys)
    if (metadata[key] !== undefined) next[key] = metadata[key] as string;
  return next;
}
