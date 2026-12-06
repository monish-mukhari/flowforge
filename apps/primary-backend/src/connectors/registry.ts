import { z } from "zod";
import {
  actionConnectorDefinitions,
  connectorDefinition,
  ACTION_CATALOG,
} from "@repo/connectors/catalog";
import type { ConnectorDefinition } from "@repo/connectors/catalog";
export type { ConnectorField } from "@repo/connectors/catalog";
export type ConnectorContract = ConnectorDefinition;
export const connectorRegistry = actionConnectorDefinitions;
export function connectorContract(key: string): ConnectorContract | undefined {
  return connectorDefinition(key);
}
export function publicConnectorContract(connector: ConnectorContract) {
  return {
    id: connector.key,
    key: connector.key,
    version: connector.version,
    name: connector.name,
    description: connector.description,
    image: connector.image,
    authType: connector.authType,
    oauthProvider: connector.oauthProvider,
    fields: connector.fields,
    events: ACTION_CATALOG[connector.key],
  };
}
