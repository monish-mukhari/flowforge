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

/** Strict, provider-neutral JSON Schema: no arbitrary objects or connection IDs. */
export function workflowProposalJsonSchema(catalog: WorkflowBuilderCatalog) {
  const object = <T extends Record<string, unknown>>(properties: T) => ({
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  });
  const strings = { type: "array", items: { type: "string" } };
  const jsonStep = (id: string, event: string | null, keys: string[]) =>
    object({
      id: { type: "string", enum: [id] },
      event:
        event === null ? { type: "null" } : { type: "string", enum: [event] },
      purpose: { type: "string" },
      fields: {
        type: "array",
        ...(keys.length ? {} : { maxItems: 0 }),
        items: object({
          key: { type: "string", ...(keys.length ? { enum: keys } : {}) },
          value: { type: "string" },
        }),
      },
    });
  return object({
    name: { type: "string" },
    description: { type: "string" },
    trigger: {
      anyOf: [
        ...catalog.triggers.flatMap((item) =>
          (item.events.length ? item.events : [{ value: null }]).map((event) =>
            jsonStep(
              item.id,
              event.value,
              item.fields.map((field) => field.key),
            ),
          ),
        ),
        { type: "null" },
      ],
    },
    actions: {
      type: "array",
      items: {
        anyOf: catalog.actions.flatMap((item) =>
          item.events.length
            ? item.events.map((event) =>
                jsonStep(
                  item.id,
                  event.value,
                  event.fields.map((field) => field.key),
                ),
              )
            : [
                jsonStep(
                  item.id,
                  null,
                  item.fields.map((field) => field.key),
                ),
              ],
        ),
      },
    },
    assumptions: strings,
    questions: strings,
    unsupported: strings,
  });
}
