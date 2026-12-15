import type {
  ActionEvent,
  ConnectorDefinition,
  ActionValidation,
} from "../types";
import { field } from "../shared/fields";
import { action } from "../shared/token-definition";
import { eventSchema } from "../shared/validation";

export function dataTool(
  key: string,
  name: string,
  description: string,
  actions: ActionEvent[],
  validation: ActionValidation = {},
): ConnectorDefinition {
  return {
    key,
    name,
    description,
    provider: "builtin",
    version: 1,
    image: key,
    icon: { src: `/connectors/${key}.svg`, monochrome: true },
    authType: "NONE",
    fields: [],
    actions,
    validation,
    schema: eventSchema(actions, validation, "", false),
  };
}
export const dataValidation: ActionValidation = {
  complete(event, raw) {
    const allowed = new Set(["event", ...event.fields.map((f) => f.key)]);
    return Object.entries(raw).some(
      ([key, value]) =>
        !allowed.has(key) || typeof value !== "string" || value.length > 64000,
    )
      ? ["Use the action's text fields, each up to 64,000 characters."]
      : [];
  },
};
export const dataTools = [
  dataTool(
    "json-tools",
    "JSON",
    "Parse JSON text or serialize a mapped value.",
    [
      action(
        "parse",
        "Parse JSON",
        "Returns the parsed JSON in value.",
        [field("input", "JSON text", { type: "textarea" })],
        true,
      ),
      action(
        "stringify",
        "Serialize JSON",
        "Returns JSON text in text. Map a complete object or list, or enter JSON.",
        [field("input", "Value", { type: "textarea" })],
        true,
      ),
    ],
    dataValidation,
  ),
  dataTool(
    "csv-tools",
    "CSV",
    "Parse CSV with headers or serialize a list of records.",
    [
      action(
        "parse",
        "Parse CSV",
        "Returns records in items and their count. The first row supplies unique column names.",
        [field("input", "CSV text", { type: "textarea" })],
        true,
      ),
      action(
        "stringify",
        "Create CSV",
        "Returns CSV text with a header row. Map a list of records or enter a JSON array.",
        [field("input", "Records", { type: "textarea", acceptsList: true })],
        true,
      ),
    ],
    dataValidation,
  ),
];
