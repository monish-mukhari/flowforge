import {
  oauthService,
  type OAuthProvider,
  type OAuthFamily,
} from "@repo/connectors/credentials";
import type { AppConnection, Prisma } from "@prisma/client";
import prisma from "./index";
import {
  isBusiness,
  businessFamilies,
} from "@repo/connectors/providers/business/services";
import { grantRequest } from "@repo/connectors/providers/business/grants";
import { notionOAuth } from "@repo/connectors/providers/notion/oauth";
import {
  decryptConnectionCredentials,
  encryptConnectionCredentials,
} from "./connection-crypto";

export type OAuthConnectorKey = OAuthProvider;

export type OAuthClients = Partial<
  Record<OAuthFamily, { clientId: string; clientSecret: string }>
>;

export class ConnectionTokenError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly revoked = false,
  ) {
    super(message);
  }
}

type TokenResult =
  | { ok: true; accessToken: string }
  | { ok: false; message: string; code: string; revoked: boolean };

function refreshRequest(
  connectorKey: OAuthConnectorKey,
  refreshToken: string,
  clients: OAuthClients,
): {
  url: string;
  headers: Record<string, string>;
  body: URLSearchParams | string;
} {
  if (connectorKey === "notion") {
    const client = clients.notion;
    if (!client)
      throw new ConnectionTokenError(
        "Notion OAuth refresh is not configured",
        "OAUTH_NOT_CONFIGURED",
      );
    return {
      url: notionOAuth.tokenUrl,
      headers: {
        authorization: `Basic ${Buffer.from(`${client.clientId}:${client.clientSecret}`).toString("base64")}`,
        "content-type": "application/json",
        "Notion-Version": notionOAuth.version,
      },
      body: JSON.stringify({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
      }),
    };
  }
  if (connectorKey !== "slack") {
    const client = clients[oauthService(connectorKey)!.family];
    if (!client)
      throw new ConnectionTokenError(
        `${connectorKey} OAuth refresh is not configured`,
        "OAUTH_NOT_CONFIGURED",
      );
    if (isBusiness(connectorKey))
      return grantRequest(connectorKey, client, {
        refresh_token: refreshToken,
      });
    return {
      url: oauthService(connectorKey)!.tokenUrl,
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: client.clientId,
        client_secret: client.clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
    };
  }

  const client = clients.slack;
  if (!client)
    throw new ConnectionTokenError(
      "Slack OAuth refresh is not configured",
      "OAUTH_NOT_CONFIGURED",
    );
  return {
    url: oauthService(connectorKey)!.tokenUrl,
    headers: {
      authorization: `Basic ${Buffer.from(`${client.clientId}:${client.clientSecret}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
  };
}

export function isRevokedOAuthError(
  connectorKey: OAuthConnectorKey,
  status: number,
  body: Record<string, unknown>,
) {
  const providerCode = String(body.error ?? "");
  if (connectorKey !== "slack")
    return status === 401 || providerCode === "invalid_grant";
  return [
    "account_inactive",
    "invalid_auth",
    "invalid_refresh_token",
    "token_expired",
    "token_revoked",
  ].includes(providerCode);
}

function oauthClientsFromEnvironment(): OAuthClients {
  const clients: OAuthClients = {};
  for (const family of [
    ...businessFamilies,
    "google",
    "slack",
    "github",
    "linear",
    "todoist",
    "discord",
    "notion",
  ] as const) {
    const clientId = process.env[`${family.toUpperCase()}_CLIENT_ID`];
    const clientSecret = process.env[`${family.toUpperCase()}_CLIENT_SECRET`];
    if (clientId && clientSecret) clients[family] = { clientId, clientSecret };
  }
  return clients;
}

/**
 * Refreshes under a PostgreSQL row lock. This is intentionally shared by the
 * API and workers because Slack refresh tokens rotate and can only be used
 * once; the lock prevents two processes from consuming the same token.
 */
export async function getConnectionAccessToken(input: {
  connectionId: string;
  connectorKey: OAuthConnectorKey;
  userId?: number;
  clients?: OAuthClients;
  fetchImpl?: typeof fetch;
  refreshSkewMs?: number;
}) {
  const clients = input.clients ?? oauthClientsFromEnvironment();
  const fetchImpl = input.fetchImpl ?? fetch;
  const result = await prisma.$transaction(
    async (tx): Promise<TokenResult> => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "AppConnection"
        WHERE "id" = ${input.connectionId}
        FOR UPDATE
      `;
      if (!locked.length)
        return {
          ok: false,
          message: `Active ${input.connectorKey} connection not found`,
          code: "CONNECTION_NOT_FOUND",
          revoked: false,
        };

      const connection = await tx.appConnection.findFirst({
        where: {
          id: input.connectionId,
          connectorKey: input.connectorKey,
          status: { not: "REVOKED" },
          ...(input.userId === undefined ? {} : { userId: input.userId }),
        },
      });
      if (!connection)
        return {
          ok: false,
          message: `Active ${input.connectorKey} connection not found`,
          code: "CONNECTION_NOT_FOUND",
          revoked: true,
        };

      const credentials = decryptConnectionCredentials(
        connection.encryptedCredentials,
      );
      const customClientId = String(credentials.oauthClientId ?? "");
      const customClientSecret = String(credentials.oauthClientSecret ?? "");
      const connectionClients =
        customClientId && customClientSecret
          ? {
              ...clients,
              [oauthService(input.connectorKey)!.family]: {
                clientId: customClientId,
                clientSecret: customClientSecret,
              },
            }
          : clients;
      const current = String(credentials.accessToken ?? "");
      if (!current)
        return connectionFailure(
          tx,
          connection,
          "Connection has no access token",
          "ACCESS_TOKEN_MISSING",
          false,
        );
      if (
        !connection.expiresAt ||
        connection.expiresAt.getTime() >
          Date.now() + (input.refreshSkewMs ?? 60_000)
      )
        return { ok: true, accessToken: current };

      const refreshToken = String(credentials.refreshToken ?? "");
      if (!refreshToken)
        return connectionFailure(
          tx,
          connection,
          "Connection has expired and cannot be refreshed",
          "REFRESH_TOKEN_MISSING",
          true,
        );

      let request: ReturnType<typeof refreshRequest>;
      try {
        request = refreshRequest(
          input.connectorKey,
          refreshToken,
          connectionClients,
        );
      } catch (error) {
        const tokenError = error as ConnectionTokenError;
        return connectionFailure(
          tx,
          connection,
          tokenError.message,
          tokenError.code,
          false,
        );
      }

      const response = await fetchImpl(request.url, {
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        method: "POST",
        headers: request.headers,
        body: request.body,
      });
      const body = (await response.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      const nextAccessToken =
        typeof body.access_token === "string" ? body.access_token : "";
      const succeeded =
        response.ok &&
        Boolean(nextAccessToken) &&
        (input.connectorKey !== "slack" || body.ok === true);
      if (!succeeded) {
        const revoked = isRevokedOAuthError(
          input.connectorKey,
          response.status,
          body,
        );
        return connectionFailure(
          tx,
          connection,
          `${input.connectorKey} token refresh failed`,
          String(body.error ?? `HTTP_${response.status}`),
          revoked,
        );
      }

      await tx.appConnection.update({
        where: { id: connection.id },
        data: {
          encryptedCredentials: encryptConnectionCredentials({
            ...credentials,
            accessToken: nextAccessToken,
            refreshToken: body.refresh_token ?? refreshToken,
          }),
          expiresAt:
            typeof body.expires_in === "number"
              ? new Date(Date.now() + body.expires_in * 1000)
              : null,
          status: "ACTIVE",
          lastError: null,
        },
      });
      return { ok: true, accessToken: nextAccessToken };
    },
    { maxWait: 5_000, timeout: 20_000 },
  );

  if (!result.ok)
    throw new ConnectionTokenError(result.message, result.code, result.revoked);
  return result.accessToken;
}

async function connectionFailure(
  tx: Prisma.TransactionClient,
  connection: AppConnection,
  message: string,
  code: string,
  revoked: boolean,
): Promise<TokenResult> {
  await tx.appConnection.update({
    where: { id: connection.id },
    data: {
      status: revoked ? "REVOKED" : "ERROR",
      lastError: message,
    },
  });
  return { ok: false, message, code, revoked };
}

export async function revokeProviderAccess(
  connectorKey: OAuthConnectorKey,
  encryptedCredentials: string,
  fetchImpl: typeof fetch = fetch,
) {
  const credentials = decryptConnectionCredentials(encryptedCredentials);
  // Never send third-party credentials to Google's fallback revocation endpoint.
  if (connectorKey === "openrouter") return;
  if (isBusiness(connectorKey)) {
    if (connectorKey === "dropbox" && credentials.accessToken) {
      const response = await fetchImpl(
        "https://api.dropboxapi.com/2/auth/token/revoke",
        {
          method: "POST",
          headers: {
            authorization: "Bearer " + String(credentials.accessToken),
          },
          redirect: "error",
          signal: AbortSignal.timeout(10000),
        },
      );
      if (!response.ok && response.status !== 401)
        throw new Error("Dropbox rejected revocation.");
    }
    return;
  }
  if (connectorKey === "notion") {
    // Old internal-token connections have no public OAuth grant to revoke.
    const token = String(credentials.accessToken ?? "");
    if (!token) return;
    const client =
      credentials.oauthClientId && credentials.oauthClientSecret
        ? {
            clientId: String(credentials.oauthClientId),
            clientSecret: String(credentials.oauthClientSecret),
          }
        : oauthClientsFromEnvironment().notion;
    if (!client) throw new Error("Notion OAuth revocation is not configured");
    const response = await fetchImpl(notionOAuth.revokeUrl, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: {
        authorization: `Basic ${Buffer.from(`${client.clientId}:${client.clientSecret}`).toString("base64")}`,
        "content-type": "application/json",
        "Notion-Version": notionOAuth.version,
      },
      body: JSON.stringify({ token }),
    });
    if (!response.ok) throw new Error("Notion rejected token revocation");
    return;
  }
  // Telegram login grants identity and bot access, not ownership of the shared bot.
  // Removing one saved account must never invalidate the application's bot token.
  if (connectorKey === "telegram") return;
  if (connectorKey === "discord") {
    const token = String(credentials.accessToken ?? "");
    if (!token) return;
    const client =
      credentials.oauthClientId && credentials.oauthClientSecret
        ? {
            clientId: String(credentials.oauthClientId),
            clientSecret: String(credentials.oauthClientSecret),
          }
        : oauthClientsFromEnvironment().discord;
    if (!client) throw new Error("Discord OAuth revocation is not configured");
    const response = await fetchImpl(
      "https://discord.com/api/oauth2/token/revoke",
      {
        method: "POST",
        headers: {
          authorization: `Basic ${Buffer.from(`${client.clientId}:${client.clientSecret}`).toString("base64")}`,
          "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ token, token_type_hint: "access_token" }),
        signal: AbortSignal.timeout(10000),
      },
    );
    if (!response.ok) throw new Error("Discord rejected token revocation");
    // OAuth revocation does not guarantee that the issued channel webhook is removed.
    if (
      typeof credentials.webhookUrl === "string" &&
      /^https:\/\/discord\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(
        credentials.webhookUrl,
      )
    ) {
      const deleted = await fetchImpl(credentials.webhookUrl, {
        method: "DELETE",
        signal: AbortSignal.timeout(10000),
      });
      if (!deleted.ok && deleted.status !== 404)
        throw new Error("Discord rejected webhook removal");
    }
    return;
  }
  if (["github", "linear", "todoist"].includes(connectorKey)) {
    const token = String(credentials.accessToken ?? "");
    if (!token) return;
    let response: Response;
    if (connectorKey === "github") {
      const client =
        credentials.oauthClientId && credentials.oauthClientSecret
          ? {
              clientId: String(credentials.oauthClientId),
              clientSecret: String(credentials.oauthClientSecret),
            }
          : oauthClientsFromEnvironment().github;
      if (!client) throw new Error("GitHub OAuth revocation is not configured");
      response = await fetchImpl(
        `https://api.github.com/applications/${encodeURIComponent(client.clientId)}/token`,
        {
          method: "DELETE",
          headers: {
            authorization: `Basic ${Buffer.from(`${client.clientId}:${client.clientSecret}`).toString("base64")}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ access_token: token }),
          signal: AbortSignal.timeout(10000),
        },
      );
    } else if (connectorKey === "linear") {
      response = await fetchImpl("https://api.linear.app/oauth/revoke", {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ token }),
        signal: AbortSignal.timeout(10000),
      });
    } else {
      const client =
        credentials.oauthClientId && credentials.oauthClientSecret
          ? {
              clientId: String(credentials.oauthClientId),
              clientSecret: String(credentials.oauthClientSecret),
            }
          : oauthClientsFromEnvironment().todoist;
      if (!client)
        throw new Error("Todoist OAuth revocation is not configured");
      response = await fetchImpl("https://api.todoist.com/api/v1/revoke", {
        method: "POST",
        headers: {
          authorization: `Basic ${Buffer.from(`${client.clientId}:${client.clientSecret}`).toString("base64")}`,
          "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ token, token_type_hint: "access_token" }),
        signal: AbortSignal.timeout(10000),
      });
    }
    if (!response.ok && ![400, 401, 404].includes(response.status))
      throw new Error(`${connectorKey} rejected token revocation`);
    return;
  }
  const token = String(
    connectorKey === "slack"
      ? (credentials.accessToken ?? "")
      : (credentials.refreshToken ?? credentials.accessToken ?? ""),
  );
  if (!token) return;
  const response =
    connectorKey === "slack"
      ? await fetchImpl("https://slack.com/api/auth.revoke", {
          method: "POST",
          headers: { authorization: `Bearer ${token}` },
        })
      : await fetchImpl("https://oauth2.googleapis.com/revoke", {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ token }),
        });
  if (!response.ok && !(connectorKey !== "slack" && response.status === 400))
    throw new Error(`${connectorKey} rejected token revocation`);
  if (connectorKey === "slack") {
    const body = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (
      body.ok !== true &&
      !isRevokedOAuthError("slack", response.status, body)
    )
      throw new Error("Slack rejected token revocation");
  }
}
