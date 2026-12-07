export const MAX_WORKFLOW_IMPORT_BYTES = 256 * 1024;

type Metadata = Record<string, unknown>;
export type WorkflowImport = {
  version: 1;
  workflow: {
    name: string;
    description?: string | null;
    trigger: { id: string; metadata: Metadata };
    actions: { id: string; metadata: Metadata }[];
  };
};

function record(value: unknown): value is Metadata {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function step(value: unknown): { id: string; metadata: Metadata } {
  if (
    !record(value) ||
    typeof value.id !== "string" ||
    !value.id.trim() ||
    (value.metadata !== undefined && !record(value.metadata))
  ) {
    throw new Error(
      "This file contains an invalid trigger or action. Choose a FlowForge workflow export.",
    );
  }
  return { id: value.id, metadata: value.metadata ?? {} };
}

export function parseWorkflowImport(text: string): WorkflowImport {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error(
      "This file is not valid JSON. Choose a FlowForge workflow export.",
    );
  }
  if (!record(value) || !record(value.workflow)) {
    throw new Error(
      "Choose a FlowForge workflow export containing a workflow, trigger, and actions.",
    );
  }
  if (value.version !== undefined && value.version !== 1) {
    throw new Error("This workflow export version is not supported.");
  }
  const workflow = value.workflow;
  if (
    typeof workflow.name !== "string" ||
    !workflow.name.trim() ||
    workflow.name.trim().length > 120
  ) {
    throw new Error("The workflow must have a name of 1–120 characters.");
  }
  if (
    workflow.description !== undefined &&
    workflow.description !== null &&
    (typeof workflow.description !== "string" ||
      workflow.description.length > 1000)
  ) {
    throw new Error(
      "The workflow description must contain at most 1,000 characters.",
    );
  }
  if (
    !Array.isArray(workflow.actions) ||
    !workflow.actions.length ||
    workflow.actions.length > 25
  ) {
    throw new Error("The workflow must contain between 1 and 25 actions.");
  }
  return {
    version: 1,
    workflow: {
      name: workflow.name.trim(),
      ...(workflow.description !== undefined
        ? { description: workflow.description as string | null }
        : {}),
      trigger: step(workflow.trigger),
      actions: workflow.actions.map(step),
    },
  };
}
