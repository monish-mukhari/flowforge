import { z } from "zod";

export const WORKFLOW_GENERATION_CREDITS = 3;
export const WORKFLOW_GENERATION_LIMIT = 5;
const field = z
  .object({ key: z.string().min(1).max(80), value: z.string().max(4000) })
  .strict();
const step = z
  .object({
    id: z.string().min(1).max(100),
    event: z.string().max(100).nullable(),
    purpose: z.string().trim().min(1).max(300),
    fields: z.array(field).max(25),
  })
  .strict();
export const workflowProposalSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(1000),
    trigger: step.nullable(),
    actions: z.array(step).max(10),
    assumptions: z.array(z.string().trim().min(1).max(400)).max(10),
    questions: z.array(z.string().trim().min(1).max(400)).max(5),
    unsupported: z.array(z.string().trim().min(1).max(400)).max(10),
  })
  .strict();
export type WorkflowProposal = z.infer<typeof workflowProposalSchema>;
export type ProposalStep = z.infer<typeof step>;
export type WorkflowBuilderCatalog = {
  triggers: {
    id: string;
    name: string;
    events: { value: string; description: string }[];
    fields: { key: string; help?: string }[];
  }[];
  actions: {
    id: string;
    name: string;
    description: string;
    fields: { key: string; help?: string }[];
    events: {
      value: string;
      description: string;
      fields: { key: string; help?: string }[];
    }[];
  }[];
};
export type WorkflowPlan = WorkflowProposal & {
  canCreate: boolean;
  requirements: string[];
};

/** Keep provider schemas bounded as the catalog grows. The server validates
 * connector/event/field combinations before any draft can be saved. */
export function workflowProposalJsonSchema(catalog: WorkflowBuilderCatalog) {
  const object = (properties: Record<string, unknown>) => ({
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  });
  const strings = { type: "array", items: { type: "string" } };
  const step = (ids: string[]) =>
    object({
      id: { type: "string", ...(ids.length ? { enum: ids } : {}) },
      event: { anyOf: [{ type: "string" }, { type: "null" }] },
      purpose: { type: "string" },
      fields: {
        type: "array",
        items: object({ key: { type: "string" }, value: { type: "string" } }),
      },
    });
  return object({
    name: { type: "string" },
    description: { type: "string" },
    trigger: {
      anyOf: [step(catalog.triggers.map((t) => t.id)), { type: "null" }],
    },
    actions: { type: "array", items: step(catalog.actions.map((a) => a.id)) },
    assumptions: strings,
    questions: strings,
    unsupported: strings,
  });
}
