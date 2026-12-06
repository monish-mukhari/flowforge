import {
  connectorDefinition,
  actionConfigurationErrors,
} from "@repo/connectors/catalog";
import type { AppOption } from "./types";
export function validateAction(action: {
  app?: AppOption;
  metadata: Record<string, string>;
}) {
  if (!action.app) return ["Choose an app for every action."];
  const definition = connectorDefinition(action.app.id);
  if (definition?.actions)
    return actionConfigurationErrors(action.app.id, action.metadata);
  return definition?.editorErrors?.(action.metadata) ?? [];
}
