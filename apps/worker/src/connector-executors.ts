import { boundedJson, jsonValue } from "@repo/connectors/builtins/data-values";
import { verifyEndpoint } from "@repo/connectors/token-runtimes";
import type { ActionInput } from "./dispatch-action";
import { hostActionRuntimeFor } from "@repo/connectors/host-runtime";
import { sendSol } from "./solana";
import {
  actionEvent,
  actionConfigurationErrors,
  missingScopes,
} from "@repo/connectors/catalog";
import { integrationRuntimeFor } from "@repo/connectors/runtime";
import prisma from "@repo/db/client";
import { decryptConnectionCredentials } from "@repo/db/connection-crypto";
import { getConnectionAccessToken } from "@repo/db/connection-oauth";
import { oauthService, type OAuthProvider } from "@repo/connectors/credentials";
import { z } from "zod";
import { parse } from "./parser";
import { sendEmail } from "./email";
import { executeDataStore } from "@repo/db/data-store";

const objectSchema = z.record(z.string(), z.unknown());

async function ownedConnection(
  connectionId: string,
  userId: number,
  connectorKey: string,
) {
  const connection = await prisma.appConnection.findFirst({
    where: {
      id: connectionId,
      connectorKey,
      status: { not: "REVOKED" },
      OR: [{ userId }, { organization: { members: { some: { userId } } } }],
    },
  });
  if (!connection)
    throw new Error(`Active ${connectorKey} connection not found`);
  return connection;
}

export async function executeConnectorAction(input: ActionInput) {
  const {
    actionType,
    connectorVersion,
    actionMetadata,
    runMetadata,
    userId,
    idempotencyKey,
  } = input;
  const runtime = integrationRuntimeFor(actionType, connectorVersion);
  const executeHost = hostActionRuntimeFor(actionType, connectorVersion);
  if (!runtime && !executeHost && connectorVersion !== 1)
    throw new Error(
      `Unsupported ${actionType} connector version: ${connectorVersion}`,
    );
  if (executeHost)
    return objectSchema.parse(
      await executeHost({
        actionMetadata,
        runMetadata,
        idempotencyKey,
        signal: input.signal,
        parse,
        sendEmail,
        dataStore: (command) => {
          if (!input.workflowId)
            throw new Error("Data Store requires a saved workflow.");
          return executeDataStore(
            userId,
            input.workflowId,
            idempotencyKey,
            command,
          );
        },
        connectionCredentials: async (id, key) => {
          const connection = await ownedConnection(id, userId, key);
          const credentials = decryptConnectionCredentials(
            connection.encryptedCredentials,
          );
          verifyEndpoint(key, credentials);
          if (oauthService(key) && credentials.accessToken) {
            const token = await getConnectionAccessToken({
              connectionId: connection.id,
              connectorKey: key as OAuthProvider,
              userId: connection.userId,
            });
            return {
              ...credentials,
              token:
                key === "linear"
                  ? `Bearer ${token}`
                  : key === "discord"
                    ? credentials.webhookUrl
                    : token,
            };
          }
          return credentials;
        },
        solanaWallet: () =>
          prisma.solanaWallet.findUnique({
            where: { userId },
            select: { encryptedSecretKey: true, network: true },
          }),
        sendSol,
      }),
    );
  if (runtime) {
    const event = actionEvent(actionType, actionMetadata);
    if (!event) throw new Error("Choose a supported action event");
    const connection = await ownedConnection(
      String(actionMetadata.connectionId),
      userId,
      actionType,
    );
    if (missingScopes(connection.scopes, event.scopes).length)
      throw new Error(
        "CONNECTION_PERMISSIONS_REQUIRED: Reconnect this account in Setup to grant this event's permissions",
      );
    const token = await getConnectionAccessToken({
      connectionId: connection.id,
      connectorKey: actionType as OAuthProvider,
      userId: connection.userId,
    });
    function renderValue(value: unknown): unknown {
      if (Array.isArray(value)) return value.map(renderValue);
      return typeof value === "string" ? parse(value, runMetadata) : value;
    }
    const rendered: Record<string, string> = Object.fromEntries(
      Object.entries(actionMetadata).map(([key, value]) => {
        if (["event", "connectionId", "columnHeaders"].includes(key))
          return [key, String(value)];
        if (
          event.fields.some((field) => field.key === key && field.acceptsJson)
        ) {
          const data = jsonValue(
            String(value),
            { actionMetadata, runMetadata, parse, idempotencyKey },
            true,
          );
          return [key, boundedJson(data)];
        }
        if (["values", "headers"].includes(key)) {
          try {
            return [
              key,
              JSON.stringify(renderValue(JSON.parse(String(value)))),
            ];
          } catch (error) {
            if (!(error instanceof SyntaxError)) throw error;
          }
        }
        return [key, parse(String(value ?? ""), runMetadata)];
      }),
    );
    rendered.event = event.value;
    const errors = actionConfigurationErrors(actionType, rendered, true);
    if (errors.length) throw new Error(errors.join(" "));
    return objectSchema.parse(
      await runtime.execute({
        token,
        metadata: rendered,
        idempotencyKey,
        signal: input.signal,
      }),
    );
  }
  return null;
}
