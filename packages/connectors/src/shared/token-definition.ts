import { field } from "./fields";
import { eventSchema } from "./validation";
import type {
  ActionEvent,
  ActionValidation,
  ConnectorDefinition,
  EventField,
} from "../types";

export function action(
  value: string,
  label: string,
  description: string,
  fields: EventField[],
  readOnly = false,
): ActionEvent {
  return {
    value,
    label,
    description,
    fields,
    readOnly,
    scopes: [],
    effect: description,
  };
}
export const message = field("text", "Message", { type: "textarea" });
export const title = field("title", "Title");
export const description = field("description", "Description", {
  required: false,
  type: "textarea",
});
export function personalToken(token: string) {
  return /^[!-~]{8,4000}$/.test(token);
}
export function tokenDefinition<K extends string>(options: {
  key: K;
  name: string;
  description: string;
  actions: ActionEvent[];
  credential: {
    label: string;
    help: string;
    valid: (value: string) => boolean;
  };
  validateField?: ActionValidation["field"];
  messageLimit?: number;
  oauthProvider?: import("../credentials").OAuthProvider;
}) {
  const { key, name, description, actions, credential } = options;
  const validation: ActionValidation = {
    field(item, value, event) {
      const errors = options.validateField?.(item, value, event);
      if (errors?.length) return errors;
      const max = item.key === "text" ? (options.messageLimit ?? 32000) : 32000;
      return value.length > max
        ? [item.label + " exceeds " + max + " characters."]
        : [];
    },
    complete(event, raw) {
      const allowed = new Set([
        "connectionId",
        "event",
        ...event.fields.map((f) => f.key),
      ]);
      return Object.entries(raw).some(
        ([k, v]) => !allowed.has(k) || typeof v !== "string",
      )
        ? [
            "Use the fields shown for this action and save credentials in Connections.",
          ]
        : [];
    },
  };
  return {
    key,
    credential,
    provider: key,
    name,
    icon: { src: `/connectors/${key}.svg`, monochrome: true },
    version: 1,
    description,
    image: key,
    authType: options.oauthProvider ? "OAUTH2" : "TOKEN",
    oauthProvider: options.oauthProvider,
    fields: [
      {
        key: "connectionId",
        type: "connection",
        label: name + " connection",
        required: true,
      },
    ],
    actions,
    validation,
    schema: eventSchema(actions, validation),
  } satisfies ConnectorDefinition & { credential: typeof credential };
}
