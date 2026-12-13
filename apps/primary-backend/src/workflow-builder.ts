import {
  actionConnectorDefinitions,
  triggerConnectorDefinitions,
  connectorDefinition,
} from "@repo/connectors/catalog";
import {
  workflowProposalSchema,
  type WorkflowBuilderCatalog,
  type WorkflowPlan,
  type ProposalStep,
} from "@repo/ai/workflow-plan";
import { HttpError } from "./errors";
import { AIActionError } from "@repo/ai/client";
import { generateWorkflowProposal } from "@repo/ai/workflow-builder-client";
import { logger } from "./logger";

/** Keep both attempts within the caller's deadline and one credit reservation. */
export async function generateWorkflowPlan(
  options: Parameters<typeof generateWorkflowProposal>[0],
  sourcePrompt = options.prompt,
): Promise<WorkflowPlan> {
  let validationFeedback: string | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const proposal = await generateWorkflowProposal({
        ...options,
        validationFeedback,
      });
      return validateWorkflowProposal(proposal, options.catalog, sourcePrompt);
    } catch (error) {
      const invalidPlan =
        error instanceof HttpError &&
        error.code === "WORKFLOW_GENERATION_INVALID_PLAN";
      const invalidOutput =
        error instanceof AIActionError &&
        error.message === "WORKFLOW_GENERATION_INVALID_OUTPUT";
      if (!invalidPlan && !invalidOutput) throw error;
      const reason = invalidPlan
        ? (error.details as { reason: string }).reason
        : "schema";
      logger.warn(
        { provider: options.provider, attempt: attempt + 1, reason },
        "workflow proposal failed validation",
      );
      if (attempt === 1 || options.signal.aborted) throw error;
      validationFeedback =
        reason === "mapping"
          ? "Invalid data mapping. Trigger inputs use direct paths such as {name}, {email}, {subject}, or {text}. steps.N refers only to an earlier ACTION, never to the trigger or the current action. The first action cannot reference steps or last."
          : `Invalid ${reason}. Use exactly the connector IDs, events, and fields allowed for each selected catalog entry. Return the complete JSON schema without secrets or invented settings.`;
    }
  }
  throw new Error("Workflow generation attempts exhausted");
}

const triggerFields: Record<string, string[]> = {
  webhook: ["childKey"],
  schedule: ["intervalSeconds"],
  polling: ["url", "method", "intervalSeconds", "itemsPath", "idPath"],
  gmail: ["search", "intervalSeconds"],
  "google-sheets": ["intervalSeconds"],
};
const blockedKey =
  /connection|password|secret|token|credential|authorization|cookie|api.?key|__proto__|constructor|prototype/i;

export function workflowBuilderCatalog(
  triggerIds: string[],
  actionIds: string[],
): WorkflowBuilderCatalog {
  const fields = (items: { key: string; help?: string; type?: string }[]) =>
    items
      .filter(
        (item) => !blockedKey.test(item.key) && item.type !== "connection",
      )
      .map(({ key, help }) => ({ key, ...(help ? { help } : {}) }));
  return {
    triggers: triggerConnectorDefinitions
      .filter((item) => triggerIds.includes(item.key))
      .map((item) => ({
        id: item.key,
        name: item.name,
        events: item
          .trigger!.events.filter(
            (event) =>
              !(item.key === "webhook" && event.value === "retrieve_poll"),
          )
          .map(({ value, description }) => ({ value, description })),
        fields: (triggerFields[item.key] ?? []).map((key) => ({ key })),
      })),
    actions: actionConnectorDefinitions
      .filter((item) => actionIds.includes(item.key))
      .map((item) => ({
        id: item.key,
        name: item.name,
        description: item.description,
        fields: fields(item.fields),
        events: (item.actions ?? []).map((event) => ({
          value: event.value,
          description: event.description,
          fields: fields(event.fields),
        })),
      })),
  };
}

function invalid(reason = "schema") {
  return new HttpError(
    502,
    "WORKFLOW_GENERATION_INVALID_PLAN",
    "Jona could not generate a valid draft after trying again. Your credits were refunded. Please retry your request.",
    { reason },
  );
}

export function planStepMetadata(step: ProposalStep) {
  return {
    ...(step.event ? { event: step.event } : {}),
    ...Object.fromEntries(step.fields.map((field) => [field.key, field.value])),
  };
}

export function validateWorkflowProposal(
  raw: unknown,
  catalog: WorkflowBuilderCatalog,
  sourcePrompt?: string,
): WorkflowPlan {
  const parsed = workflowProposalSchema.safeParse(raw);
  if (!parsed.success) throw invalid();
  const proposal = parsed.data;
  const requirements = new Set<string>();
  function check(step: ProposalStep, index: number, trigger: boolean) {
    const entry = (trigger ? catalog.triggers : catalog.actions).find(
      (item) => item.id === step.id,
    );
    if (!entry) throw invalid("connector");
    const event = entry.events.find((item) => item.value === step.event);
    if (
      (entry.events.length && !event) ||
      (!entry.events.length && step.event !== null)
    )
      throw invalid("event");
    const selectedFields = !trigger
      ? (catalog.actions
          .find((item) => item.id === step.id)
          ?.events.find((item) => item.value === step.event)?.fields ??
        entry.fields)
      : entry.fields;
    const allowed = new Set(selectedFields.map((field) => field.key));
    const seen = new Set<string>();
    for (const { key, value } of step.fields) {
      if (blockedKey.test(key) || !allowed.has(key) || seen.has(key))
        throw invalid("field");
      seen.add(key);
      for (const match of value.matchAll(/\{([\w-]+(?:\.[\w-]+)*)\}/g)) {
        const path = match[1]!.split(".");
        if (
          trigger ||
          path.some((segment) =>
            ["__proto__", "constructor", "prototype"].includes(segment),
          )
        )
          throw invalid("mapping");
        if (
          path[0] === "steps" &&
          (path.length < 3 ||
            !/^\d+$/.test(path[1]!) ||
            Number(path[1]) >= index)
        )
          throw invalid("mapping");
        if (path[0] === "last" && (index === 0 || path.length < 2))
          throw invalid("mapping");
      }
      if (key === "headers") {
        let headers: unknown;
        try {
          headers = JSON.parse(value || "{}");
        } catch {
          throw invalid();
        }
        if (
          !headers ||
          typeof headers !== "object" ||
          Array.isArray(headers) ||
          Object.keys(headers).some((key) => blockedKey.test(key))
        )
          throw invalid();
      }
      if (key === "url" && value) {
        try {
          const url = new URL(value.replace(/\{[\w.-]+\}/g, "mapped-value"));
          if (
            url.protocol !== "https:" ||
            url.username ||
            url.password ||
            [...url.searchParams.keys()].some((key) => blockedKey.test(key))
          )
            throw invalid();
        } catch {
          throw invalid();
        }
      }
    }
    const label = trigger ? "Trigger" : `Step ${index + 1}`;
    const definition = connectorDefinition(step.id)!;
    // Account-scoped resources must be chosen through the authenticated builder,
    // even when a model emits a plausible-looking ID or a placeholder.
    const resources = new Set(
      (
        definition.actions?.find((item) => item.value === step.event)?.fields ??
        []
      )
        .filter((item) => item.resource)
        .map((item) => item.key),
    );
    step.fields = step.fields.filter((field) => {
      if (resources.has(field.key)) return false;
      if (
        sourcePrompt !== undefined &&
        field.value &&
        ["url", "email", "address"].includes(field.key) &&
        (field.key === "url" || !/\{[\w.-]+\}/.test(field.value)) &&
        !sourcePrompt.includes(field.value)
      ) {
        requirements.add(
          `${label}: supply your ${field.key === "url" ? "HTTPS endpoint" : field.key === "email" ? "email recipient" : "recipient address"} in the builder.`,
        );
        return false;
      }
      return true;
    });
    if (definition.authType === "OAUTH2" || definition.authType === "TOKEN")
      requirements.add(
        `${label}: choose your ${entry.name} account and select the account-specific resources.`,
      );
    else if (step.id === "ai")
      requirements.add(
        `${label}: review the Jona model, prompt, and available credits.`,
      );
    else if (step.id === "solana")
      requirements.add(
        `${label}: review the devnet wallet, recipient, and amount.`,
      );
    requirements.add(`${label}: review configuration and test with your data.`);
  }
  if (proposal.trigger) check(proposal.trigger, -1, true);
  proposal.actions.forEach((step, index) => check(step, index, false));
  if (proposal.actions.filter((step) => step.id === "ai").length > 5)
    throw invalid();
  return {
    ...proposal,
    canCreate: Boolean(
      proposal.trigger &&
        proposal.actions.length &&
        !proposal.questions.length &&
        !proposal.unsupported.length,
    ),
    requirements: [...requirements],
  };
}
