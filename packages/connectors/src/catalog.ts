import { flow } from "./builtins/flow";
export { flowPaths, skippedSteps } from "./builtins/flow";
import { builtinDefinitions } from "./builtins/definitions";
import { tools } from "./builtins/tools";
import { dataTools } from "./builtins/data-tools";
import { dataStoreDefinition } from "./builtins/data-store";
import { tokenDefinitions } from "./token-connections";
import { gmailDefinition } from "./providers/google/gmail/definition";
import { jonaDefinition } from "./providers/jona/definition";
import { smtpDefinition } from "./providers/smtp/definition";
import { solanaDefinition } from "./providers/solana/definition";
import { httpDefinition } from "./providers/http/definition";
import { slackDefinition } from "./providers/slack/definition";
import { sheetsDefinition } from "./providers/google/sheets/definition";
import { businessDefinitions } from "./providers/business/definition";
import { workspaceDefinitions } from "./providers/google/workspace/definition";
import { driveDefinition } from "./providers/google/drive/definition";
import { z } from "zod";
import type { ConnectorDefinition } from "./types";
import { eventErrors } from "./shared/validation";
export type {
  ConnectorDefinition,
  ConnectorField,
  ActionEvent,
  EventField,
  Resource,
} from "./types";
export { GMAIL_ACTIONS } from "./providers/google/gmail/actions";
export { SHEETS_ACTIONS } from "./providers/google/sheets/actions";
export { SLACK_ACTIONS } from "./providers/slack/actions";
export const connectorDefinitions: ConnectorDefinition[] = [
  gmailDefinition,
  jonaDefinition,
  smtpDefinition,
  solanaDefinition,
  httpDefinition,
  slackDefinition,
  sheetsDefinition,
  driveDefinition,
  ...workspaceDefinitions,
  ...businessDefinitions,
  ...builtinDefinitions,
  flow,
  ...tools,
  ...dataTools,
  dataStoreDefinition,
  ...tokenDefinitions,
];
export function createDefinitionRegistry(
  entries: readonly ConnectorDefinition[],
) {
  const map = new Map<string, ConnectorDefinition>();
  for (const definition of entries) {
    if (map.has(definition.key))
      throw new Error(`Duplicate connector definition: ${definition.key}`);
    if (!Number.isSafeInteger(definition.version) || definition.version < 1)
      throw new Error(`Invalid connector version: ${definition.key}`);
    for (const events of [definition.actions, definition.trigger?.events]) {
      if (
        events &&
        new Set(events.map((event) => event.value)).size !== events.length
      )
        throw new Error(`Duplicate event in ${definition.key}`);
    }
    map.set(definition.key, definition);
  }
  return { get: (key: string) => map.get(key), list: () => [...map.values()] };
}
export const definitions = createDefinitionRegistry(connectorDefinitions);
export const connectorDefinition = definitions.get;
export const actionConnectorDefinitions = connectorDefinitions.filter(
  (definition) => !definition.triggerOnly && !definition.internal,
);
export const triggerConnectorDefinitions = connectorDefinitions.filter(
  (definition) => definition.trigger,
);
export const ACTION_CATALOG: Record<string, import("./types").ActionEvent[]> =
  Object.fromEntries(
    connectorDefinitions
      .filter((item) => item.actions)
      .map((item) => [item.key, item.actions!]),
  );
export function actionEvent(app: string, metadata: Record<string, unknown>) {
  const definition = connectorDefinition(app);
  return definition?.actions?.find(
    (event) =>
      event.value === (metadata.event ?? definition.defaultActionEvent),
  );
}
export function actionConfigurationErrors(
  app: string,
  raw: Record<string, unknown>,
  rendered = false,
) {
  const definition = connectorDefinition(app);
  return eventErrors(
    definition?.actions ?? [],
    raw,
    rendered,
    definition?.validation,
    definition?.defaultActionEvent,
    definition?.authType === "OAUTH2" || definition?.authType === "TOKEN",
  );
}
export function connectorActionSchema(app: string) {
  return z.record(z.string(), z.unknown()).superRefine((value, ctx) => {
    for (const message of actionConfigurationErrors(app, value))
      ctx.addIssue({ code: "custom", message });
  });
}
export function missingScopes(raw: unknown, required: string[]) {
  const granted = Array.isArray(raw)
    ? raw.filter((item): item is string => typeof item === "string")
    : [];
  return required.filter(
    (scope) =>
      !granted.includes(scope) &&
      !(
        scope.startsWith("https://www.googleapis.com/auth/gmail.") &&
        granted.includes("https://mail.google.com/")
      ),
  );
}
