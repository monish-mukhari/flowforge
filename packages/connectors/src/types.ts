import type { z } from "zod";
export type Resource =
  | "labels"
  | "messages"
  | "threads"
  | "spreadsheets"
  | "sheet-tabs"
  | "columns"
  | "rows"
  | "channels"
  | "slack-messages"
  | "emoji"
  | (string & {});
export type EventField = {
  acceptsJson?: boolean;
  acceptsList?: boolean;
  key: string;
  label: string;
  required?: boolean;
  type?: "textarea" | "number" | "select" | "row";
  resource?: Resource;
  widget?: string;
  options?: { value: string; label: string }[];
  help?: string;
  placeholder?: string;
};
export type ActionEvent = {
  value: string;
  label: string;
  description: string;
  fields: EventField[];
  readOnly?: boolean;
  scopes: string[];
  effect: string;
};

export type ConnectorField = {
  key: string;
  label: string;
  type: "text" | "textarea" | "select" | "connection";
  placeholder?: string;
  required?: boolean;
  options?: { label: string; value: string }[];
};
export type ActionValidation = {
  optionalField?: (
    key: string,
    event: ActionEvent,
    raw: Record<string, unknown>,
    rendered: boolean,
  ) => boolean;
  field?: (field: EventField, value: string, event: ActionEvent) => string[];
  complete?: (event: ActionEvent, raw: Record<string, unknown>) => string[];
};
export type ConnectorDefinition = {
  icon?: { src?: string; name?: string; monochrome?: boolean };
  editorErrors?: (metadata: Record<string, string>) => string[];
  dependencies?: Record<string, string[]>;
  accountFields?: string[];
  key: string;
  provider: string;
  version: number;
  name: string;
  description: string;
  image: string;
  authType: "NONE" | "OPTIONAL_CONNECTION" | "OAUTH2" | "TOKEN";
  oauthProvider?: import("./credentials").OAuthProvider;
  triggerOnly?: boolean;
  internal?: boolean;
  fields: ConnectorField[];
  schema: z.ZodType<Record<string, unknown>>;
  actions?: ActionEvent[];
  defaultActionEvent?: string;
  validation?: ActionValidation;
  trigger?: {
    events: readonly {
      value: string;
      label: string;
      description: string;
      kind?: string;
    }[];
    schema: z.ZodTypeAny;
    defaultEvent?: string;
  };
};
