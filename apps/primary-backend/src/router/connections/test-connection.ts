import { oauthService, type OAuthProvider } from "@repo/connectors/credentials";
import { accountProfile } from "@repo/connectors/providers/business/http";
import { isBusiness } from "@repo/connectors/providers/business/services";
import nodemailer from "nodemailer";
import { decryptConnectionCredentials } from "@repo/db/connection-crypto";
import {
  ConnectionTokenError,
  getConnectionAccessToken,
  isRevokedOAuthError,
} from "@repo/db/connection-oauth";
import { config } from "../../config";
import { isTokenApp } from "@repo/connectors/token-connections";
import {
  testTokenConnection,
  verifyEndpoint,
} from "@repo/connectors/token-runtimes";

export async function testConnection(connection: {
  id: string;
  userId: number;
  connectorKey: string;
  encryptedCredentials: string;
}) {
  const credentials = decryptConnectionCredentials(
    connection.encryptedCredentials,
  );
  if (isBusiness(connection.connectorKey)) {
    const token = await getConnectionAccessToken({
      connectionId: connection.id,
      connectorKey: connection.connectorKey,
      userId: connection.userId,
    });
    await accountProfile(connection.connectorKey, token);
    return;
  }
  if (isTokenApp(connection.connectorKey)) {
    verifyEndpoint(connection.connectorKey, credentials);
    const token = credentials.accessToken
      ? await getConnectionAccessToken({
          connectionId: connection.id,
          connectorKey: connection.connectorKey as OAuthProvider,
          userId: connection.userId,
        })
      : String(credentials.token ?? "");
    await testTokenConnection(
      connection.connectorKey,
      credentials.accessToken && connection.connectorKey === "linear"
        ? `Bearer ${token}`
        : connection.connectorKey === "discord" && credentials.webhookUrl
          ? String(credentials.webhookUrl)
          : token,
    );
    return;
  }
  if (connection.connectorKey === "email") {
    const transport = nodemailer.createTransport({
      host: String(credentials.host),
      port: Number(credentials.port),
      secure: Boolean(credentials.secure),
      auth: credentials.username
        ? {
            user: String(credentials.username),
            pass: String(credentials.password ?? ""),
          }
        : undefined,
    });
    await transport.verify();
    return;
  }
  if (connection.connectorKey === "http") return;
  if (connection.connectorKey === "ai") {
    const url =
      credentials.provider === "gemini"
        ? "https://generativelanguage.googleapis.com/v1beta/models"
        : "https://api.openai.com/v1/models";
    const headers: Record<string, string> =
      credentials.provider === "gemini"
        ? { "x-goog-api-key": String(credentials.apiKey) }
        : { authorization: `Bearer ${String(credentials.apiKey)}` };
    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok)
      throw new Error(`Jona key check failed (HTTP ${response.status})`);
    return;
  }
  const connectorKey = connection.connectorKey as
    | "slack"
    | "google-sheets"
    | "google-drive"
    | "google-calendar"
    | "google-docs"
    | "google-forms"
    | "gmail";
  const accessToken = await getConnectionAccessToken({
    connectionId: connection.id,
    connectorKey,
    userId: connection.userId,
    clients: {
      ...(config.SLACK_CLIENT_ID && config.SLACK_CLIENT_SECRET
        ? {
            slack: {
              clientId: config.SLACK_CLIENT_ID,
              clientSecret: config.SLACK_CLIENT_SECRET,
            },
          }
        : {}),
      ...(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET
        ? {
            google: {
              clientId: config.GOOGLE_CLIENT_ID,
              clientSecret: config.GOOGLE_CLIENT_SECRET,
            },
          }
        : {}),
    },
  });
  const target = oauthService(connection.connectorKey)!.testUrl;
  const response = await fetch(target, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  const body = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (!response.ok || (connection.connectorKey === "slack" && body.ok !== true))
    throw new ConnectionTokenError(
      `${connection.connectorKey} connection test failed`,
      String(body.error ?? `HTTP_${response.status}`),
      isRevokedOAuthError(connectorKey, response.status, body),
    );
}
