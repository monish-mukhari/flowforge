import { oauthService } from "@repo/connectors/credentials";
import { googleOAuth } from "@repo/connectors/providers/google/oauth";
import { ACTION_CATALOG } from "@repo/connectors/catalog";
import { createHash, randomBytes } from "node:crypto";
import { Router } from "express";
import nodemailer from "nodemailer";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import prisma from "@repo/db/client";
import {
  decryptConnectionCredentials,
  encryptConnectionCredentials,
} from "@repo/db/connection-crypto";
import {
  ConnectionTokenError,
  getConnectionAccessToken,
  isRevokedOAuthError,
  revokeProviderAccess,
} from "@repo/db/connection-oauth";
import { config } from "../config";
import { asyncRoute, HttpError } from "../errors";
import { authMiddleware } from "../middleware";
import {
  connectorContract,
  connectorRegistry,
  publicConnectorContract,
} from "../connectors/registry";
import { logger } from "../logger";
import {
  connectionOptions,
  connectionOptionsQuery,
} from "../connection-options";

const router = Router();
const idSchema = z.object({ connectionId: z.string().uuid() });
const createSchema = z.discriminatedUnion("connectorKey", [
  z.object({
    connectorKey: z.literal("ai"),
    name: z.string().trim().min(1).max(120),
    credentials: z
      .object({
        provider: z.enum(["gemini", "openai"]),
        apiKey: z.string().trim().min(10).max(4000),
      })
      .strict(),
  }),
  z.object({
    connectorKey: z.literal("email"),
    name: z.string().trim().min(1).max(120),
    credentials: z.object({
      host: z.string().trim().min(1).max(255),
      port: z.coerce.number().int().min(1).max(65535),
      secure: z.boolean().default(false),
      username: z.string().max(255).optional(),
      password: z.string().max(1000).optional(),
      from: z.string().email().max(254),
    }),
  }),
  z.object({
    connectorKey: z.literal("http"),
    name: z.string().trim().min(1).max(120),
    credentials: z.object({
      authType: z.enum(["NONE", "BEARER", "API_KEY", "BASIC"]),
      token: z.string().max(4000).optional(),
      headerName: z
        .string()
        .regex(/^[A-Za-z0-9-]+$/)
        .max(100)
        .optional(),
      apiKey: z.string().max(4000).optional(),
      username: z.string().max(1000).optional(),
      password: z.string().max(4000).optional(),
    }),
  }),
]);
const providerSchema = z.object({
  provider: z.enum(["slack", "google-sheets", "gmail"]),
});
const callbackSchema = z.object({
  state: z.string().min(32),
  code: z.string().min(1).optional(),
  error: z.string().optional(),
});
const oauthStartSchema = z
  .object({
    clientId: z.string().trim().min(1).max(1000).optional(),
    clientSecret: z.string().trim().min(1).max(4000).optional(),
    popup: z.boolean().default(false),
    requiredScopes: z
      .array(z.string())
      .max(20)
      .default([])
      .refine(
        (values) =>
          values.every((value) =>
            Object.values(ACTION_CATALOG)
              .flatMap((events) => events.flatMap((event) => event.scopes))
              .includes(value),
          ),
        "Unsupported permission request",
      ),
    reconnectConnectionId: z.string().uuid().optional(),
  })
  .refine((value) => Boolean(value.clientId) === Boolean(value.clientSecret), {
    message: "Client ID and client secret must be provided together",
  });

type OAuthClient = { clientId: string; clientSecret: string };

function hashState(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function callbackUrl(provider: string) {
  return `${config.APP_PUBLIC_URL}/api/v1/connections/oauth/${provider}/callback`;
}

function publicConnection<T extends { encryptedCredentials: string }>(
  connection: T,
) {
  const { encryptedCredentials: _secret, ...safe } = connection;
  return safe;
}

async function exchangeSlack(code: string, client: OAuthClient) {
  const response = await fetch("https://slack.com/api/oauth.v2.access", {
    signal: AbortSignal.timeout(10000),
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${client.clientId}:${client.clientSecret}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ code, redirect_uri: callbackUrl("slack") }),
  });
  const body = (await response.json()) as Record<string, unknown>;
  if (!response.ok || body.ok !== true || typeof body.access_token !== "string")
    throw new HttpError(
      400,
      "OAUTH_EXCHANGE_FAILED",
      `Slack rejected the authorization code: ${String(body.error ?? response.status)}`,
    );
  const team = body.team as { id?: string; name?: string } | undefined;
  return {
    credentials: {
      accessToken: body.access_token,
      refreshToken: body.refresh_token,
      tokenType: body.token_type,
    },
    externalAccountId: team?.id,
    externalAccountName: team?.name ?? "Slack workspace",
    scopes: String(body.scope ?? "")
      .split(",")
      .filter(Boolean),
    expiresAt:
      typeof body.expires_in === "number"
        ? new Date(Date.now() + body.expires_in * 1000)
        : null,
  };
}

async function exchangeGoogle(
  code: string,
  codeVerifier: string,
  client: OAuthClient,
  provider: "google-sheets" | "gmail",
) {
  const response = await fetch(googleOAuth.tokenUrl, {
    signal: AbortSignal.timeout(10000),
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: client.clientId,
      client_secret: client.clientSecret,
      redirect_uri: callbackUrl(provider),
      grant_type: "authorization_code",
      code_verifier: codeVerifier,
    }),
  });
  const body = (await response.json()) as Record<string, unknown>;
  if (!response.ok || typeof body.access_token !== "string")
    throw new HttpError(
      400,
      "OAUTH_EXCHANGE_FAILED",
      "Google rejected the authorization code",
    );
  if (
    provider === "gmail" &&
    !String(body.scope ?? "")
      .split(" ")
      .some((scope) =>
        [
          "https://www.googleapis.com/auth/gmail.readonly",
          "https://www.googleapis.com/auth/gmail.modify",
          "https://mail.google.com/",
        ].includes(scope),
      )
  )
    throw new HttpError(
      400,
      "GMAIL_PERMISSION_REQUIRED",
      "Grant read access to Gmail to connect this account.",
    );
  const profileResponse = await fetch(
    googleOAuth.userInfoUrl,
    {
      signal: AbortSignal.timeout(10000),
      headers: { authorization: `Bearer ${body.access_token}` },
    },
  );
  const profile = profileResponse.ok
    ? ((await profileResponse.json()) as Record<string, unknown>)
    : {};
  return {
    credentials: {
      accessToken: body.access_token,
      refreshToken: body.refresh_token,
      tokenType: body.token_type,
    },
    externalAccountId:
      typeof profile.sub === "string" ? profile.sub : undefined,
    externalAccountName:
      typeof profile.email === "string" ? profile.email : "Google account",
    scopes: String(body.scope ?? "")
      .split(" ")
      .filter(Boolean),
    expiresAt:
      typeof body.expires_in === "number"
        ? new Date(Date.now() + body.expires_in * 1000)
        : null,
  };
}

async function testConnection(connection: {
  id: string;
  userId: number;
  connectorKey: string;
  encryptedCredentials: string;
}) {
  const credentials = decryptConnectionCredentials(
    connection.encryptedCredentials,
  );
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

router.get(
  "/catalog",
  authMiddleware,
  asyncRoute(async (_req, res) => {
    res.json({
      connectors: connectorRegistry.map((connector) => ({
        ...publicConnectorContract(connector),
        oauthConfigured:
          connector.oauthProvider === "slack"
            ? Boolean(config.SLACK_CLIENT_ID && config.SLACK_CLIENT_SECRET)
            : ["google-sheets", "gmail"].includes(connector.oauthProvider ?? "")
              ? Boolean(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET)
              : undefined,
      })),
    });
  }),
);

router.get(
  "/",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const connections = await prisma.appConnection.findMany({
      where: {
        OR: [
          { userId: req.userId! },
          { organization: { members: { some: { userId: req.userId! } } } },
        ],
      },
      include: { organization: { select: { id: true, name: true } } },
      orderBy: { updatedAt: "desc" },
    });
    res.json({
      connections: connections.map((connection) => ({
        ...publicConnection(connection),
        owned: connection.userId === req.userId!,
      })),
    });
  }),
);

router.patch(
  "/:connectionId",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const { connectionId } = idSchema.parse(req.params);
    const { name } = z
      .object({ name: z.string().trim().min(1).max(120) })
      .strict()
      .parse(req.body);
    const updated = await prisma.appConnection.updateMany({
      where: { id: connectionId, userId: req.userId! },
      data: { name },
    });
    if (!updated.count)
      throw new HttpError(404, "CONNECTION_NOT_FOUND", "Connection not found");
    res.json({
      connection: publicConnection(
        await prisma.appConnection.findUniqueOrThrow({
          where: { id: connectionId },
        }),
      ),
    });
  }),
);

router.get(
  "/:connectionId/workflows",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const { connectionId } = idSchema.parse(req.params);
    const connection = await prisma.appConnection.findFirst({
      where: {
        id: connectionId,
        OR: [
          { userId: req.userId! },
          { organization: { members: { some: { userId: req.userId! } } } },
        ],
      },
    });
    if (!connection)
      throw new HttpError(404, "CONNECTION_NOT_FOUND", "Connection not found");
    const where: Prisma.ZapWhereInput = {
      OR: [
        { userId: req.userId! },
        { organization: { members: { some: { userId: req.userId! } } } },
      ],
      AND: [
        {
          OR: [
            {
              actions: {
                some: {
                  metadata: { path: ["connectionId"], equals: connectionId },
                },
              },
            },
            {
              trigger: {
                metadata: { path: ["connectionId"], equals: connectionId },
              },
            },
          ],
        },
      ],
    };
    const [workflows, count] = await Promise.all([
      prisma.zap.findMany({
        where,
        select: { id: true, name: true, status: true },
        take: 100,
        orderBy: { updatedAt: "desc" },
      }),
      prisma.zap.count({ where }),
    ]);
    res.setHeader("Cache-Control", "no-store");
    res.json({ workflows, count });
  }),
);

router.get(
  "/:connectionId/options",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const { connectionId } = idSchema.parse(req.params);
    const query = connectionOptionsQuery.parse(req.query);
    const connection = await prisma.appConnection.findFirst({
      where: {
        id: connectionId,
        status: { not: "REVOKED" },
        OR: [
          { userId: req.userId! },
          { organization: { members: { some: { userId: req.userId! } } } },
        ],
      },
    });
    if (!connection)
      throw new HttpError(
        404,
        "CONNECTION_NOT_FOUND",
        "Active connection not found",
      );
    if (
      connection.connectorKey !== "slack" &&
      connection.connectorKey !== "google-sheets" &&
      connection.connectorKey !== "gmail"
    )
      throw new HttpError(
        400,
        "INVALID_RESOURCE",
        "This app does not have account options",
      );
    let accessToken: string;
    try {
      accessToken = await getConnectionAccessToken({
        connectionId,
        connectorKey: connection.connectorKey,
      });
    } catch (error) {
      if (error instanceof ConnectionTokenError)
        throw new HttpError(
          400,
          "CONNECTION_RECONNECT_REQUIRED",
          "Reconnect this account in Setup, then refresh the options.",
        );
      throw error;
    }
    res.setHeader("Cache-Control", "no-store");
    res.json(
      await connectionOptions(connection.connectorKey, accessToken, query),
    );
  }),
);

router.get(
  "/oauth/result/:flowId",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const flowId = z.string().uuid().parse(req.params.flowId);
    const state = await prisma.oAuthState.findFirst({
      where: {
        id: flowId,
        userId: req.userId!,
        popup: true,
        expiresAt: { gt: new Date() },
      },
    });
    if (!state)
      throw new HttpError(
        404,
        "OAUTH_FLOW_EXPIRED",
        "Sign-in expired. Please try connecting again.",
      );
    res.setHeader("Cache-Control", "no-store");
    res.json({
      complete: Boolean(state.completedAt),
      connectionId: state.resultConnectionId,
      error: state.resultError,
    });
  }),
);

router.post(
  "/:connectionId/share",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const { connectionId } = idSchema.parse(req.params);
    const input = z
      .object({ organizationId: z.string().uuid() })
      .parse(req.body);
    const connection = await prisma.appConnection.findFirst({
      where: { id: connectionId, userId: req.userId! },
    });
    if (!connection)
      throw new HttpError(404, "CONNECTION_NOT_FOUND", "Connection not found");
    const member = await prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId: input.organizationId,
          userId: req.userId!,
        },
      },
    });
    if (!member || !["OWNER", "ADMIN"].includes(member.role))
      throw new HttpError(
        403,
        "ROLE_REQUIRED",
        "Owner or admin access is required to share connections",
      );
    const updated = await prisma.appConnection.update({
      where: { id: connectionId },
      data: { organizationId: input.organizationId },
    });
    await prisma.auditEvent.create({
      data: {
        organizationId: input.organizationId,
        actorId: req.userId!,
        action: "connection.shared",
        resourceType: "connection",
        resourceId: connectionId,
      },
    });
    res.json({ connection: publicConnection(updated) });
  }),
);

router.post(
  "/",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const input = createSchema.parse(req.body);
    const connection = await prisma.appConnection.create({
      data: {
        userId: req.userId!,
        connectorKey: input.connectorKey,
        name: input.name,
        encryptedCredentials: encryptConnectionCredentials(input.credentials),
        ...(input.connectorKey === "ai"
          ? {
              externalAccountName: input.credentials.provider,
              externalAccountId: input.credentials.provider,
            }
          : {}),
      },
    });
    res.status(201).json({ connection: publicConnection(connection) });
  }),
);

router.post(
  "/:connectionId/test",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const { connectionId } = idSchema.parse(req.params);
    const connection = await prisma.appConnection.findFirst({
      where: { id: connectionId, userId: req.userId! },
    });
    if (!connection)
      throw new HttpError(404, "CONNECTION_NOT_FOUND", "Connection not found");
    try {
      await testConnection(connection);
      const updated = await prisma.appConnection.update({
        where: { id: connection.id },
        data: { status: "ACTIVE", lastTestedAt: new Date(), lastError: null },
      });
      res.json({ connection: publicConnection(updated) });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Connection test failed";
      await prisma.appConnection.update({
        where: { id: connection.id },
        data: {
          status:
            error instanceof ConnectionTokenError && error.revoked
              ? "REVOKED"
              : "ERROR",
          lastTestedAt: new Date(),
          lastError: message,
        },
      });
      throw new HttpError(400, "CONNECTION_TEST_FAILED", message);
    }
  }),
);

router.delete(
  "/:connectionId",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const { connectionId } = idSchema.parse(req.params);
    const connection = await prisma.appConnection.findFirst({
      where: { id: connectionId, userId: req.userId! },
    });
    if (!connection)
      throw new HttpError(404, "CONNECTION_NOT_FOUND", "Connection not found");
    if (["slack", "google-sheets", "gmail"].includes(connection.connectorKey))
      try {
        await revokeProviderAccess(
          connection.connectorKey as "slack" | "google-sheets" | "gmail",
          connection.encryptedCredentials,
        );
      } catch (error) {
        logger.warn(
          { err: error, connectionId, connectorKey: connection.connectorKey },
          "provider token revocation failed; removing local credentials",
        );
      }
    await prisma.appConnection.delete({ where: { id: connection.id } });
    res.status(204).send();
  }),
);

router.post(
  "/oauth/:provider/start",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const { provider } = providerSchema.parse(req.params);
    const suppliedClient = oauthStartSchema.parse(req.body);
    let reconnectConnection;
    if (suppliedClient.reconnectConnectionId) {
      reconnectConnection = await prisma.appConnection.findFirst({
        where: {
          id: suppliedClient.reconnectConnectionId,
          userId: req.userId!,
          connectorKey: provider,
        },
      });
      if (!reconnectConnection)
        throw new HttpError(
          404,
          "CONNECTION_NOT_FOUND",
          "Connection not found",
        );
    }
    const definition = connectorContract(provider);
    if (!definition?.oauthProvider)
      throw new HttpError(
        400,
        "OAUTH_NOT_SUPPORTED",
        "Connector does not support OAuth",
      );
    const configuredClient: OAuthClient | undefined =
      provider === "slack"
        ? config.SLACK_CLIENT_ID && config.SLACK_CLIENT_SECRET
          ? {
              clientId: config.SLACK_CLIENT_ID,
              clientSecret: config.SLACK_CLIENT_SECRET,
            }
          : undefined
        : config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET
          ? {
              clientId: config.GOOGLE_CLIENT_ID,
              clientSecret: config.GOOGLE_CLIENT_SECRET,
            }
          : undefined;
    const savedCredentials = reconnectConnection
      ? decryptConnectionCredentials(reconnectConnection.encryptedCredentials)
      : undefined;
    const savedClient =
      typeof savedCredentials?.oauthClientId === "string" &&
      typeof savedCredentials?.oauthClientSecret === "string"
        ? {
            clientId: savedCredentials.oauthClientId,
            clientSecret: savedCredentials.oauthClientSecret,
          }
        : undefined;
    const customClient =
      suppliedClient.clientId && suppliedClient.clientSecret
        ? {
            clientId: suppliedClient.clientId,
            clientSecret: suppliedClient.clientSecret,
          }
        : savedClient;
    const oauthClient = customClient ?? configuredClient;
    if (!oauthClient)
      throw new HttpError(
        503,
        "OAUTH_NOT_CONFIGURED",
        `${provider === "slack" ? "Slack" : "Google"} sign-in is not available yet. Ask your FlowForge administrator to enable it.`,
      );
    const state = randomBytes(32).toString("base64url");
    const verifier = randomBytes(48).toString("base64url");
    await prisma.oAuthState.deleteMany({
      where: { expiresAt: { lte: new Date() } },
    });
    const flow = await prisma.oAuthState.create({
      data: {
        userId: req.userId!,
        connectorKey: provider,
        tokenHash: hashState(state),
        popup: suppliedClient.popup,
        reconnectConnectionId: suppliedClient.reconnectConnectionId,
        codeVerifier: provider !== "slack" ? verifier : null,
        encryptedClientCredentials: customClient
          ? encryptConnectionCredentials(customClient)
          : null,
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });
    let authorizationUrl: URL;
    if (provider === "slack") {
      authorizationUrl = new URL(oauthService(provider)!.authorizationUrl);
      authorizationUrl.search = new URLSearchParams({
        client_id: oauthClient.clientId,
        scope: oauthService(provider)!.scopes(suppliedClient.requiredScopes,z.array(z.string()).catch([]).parse(reconnectConnection?.scopes)).filter(value=>!value.startsWith("https:")).join(","),
        redirect_uri: callbackUrl(provider),
        state,
      }).toString();
    } else {
      authorizationUrl = new URL(oauthService(provider)!.authorizationUrl);
      authorizationUrl.search = new URLSearchParams({
        client_id: oauthClient.clientId,
        redirect_uri: callbackUrl(provider),
        response_type: "code",
        access_type: "offline",
        prompt: "consent",
        include_granted_scopes: provider === "gmail" ? "false" : "true",
        scope:oauthService(provider)!.scopes(suppliedClient.requiredScopes,z.array(z.string()).catch([]).parse(reconnectConnection?.scopes)).join(" "),
        state,
        code_challenge_method: "S256",
        code_challenge: createHash("sha256")
          .update(verifier)
          .digest("base64url"),
      }).toString();
    }
    res.json({
      authorizationUrl: authorizationUrl.toString(),
      flowId: flow.id,
    });
  }),
);

router.get(
  "/oauth/:provider/callback",
  asyncRoute(async (req, res) => {
    const { provider } = providerSchema.parse(req.params);
    const query = callbackSchema.parse(req.query);
    const state = await prisma.oAuthState.findUnique({
      where: { tokenHash: hashState(query.state) },
    });
    if (
      !state ||
      state.connectorKey !== provider ||
      state.expiresAt <= new Date() ||
      state.consumedAt
    )
      throw new HttpError(
        400,
        "INVALID_OAUTH_STATE",
        "OAuth state is invalid or expired",
      );
    const consumed = await prisma.oAuthState.updateMany({
      where: { id: state.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (!consumed.count)
      throw new HttpError(
        400,
        "INVALID_OAUTH_STATE",
        "Sign-in has already been processed",
      );
    async function finish(connectionId?: string, error?: string) {
      await prisma.oAuthState.update({
        where: { id: state!.id },
        data: {
          completedAt: new Date(),
          resultConnectionId: connectionId ?? null,
          resultError: error ?? null,
          encryptedClientCredentials: null,
          codeVerifier: null,
        },
      });
      return res.redirect(
        state!.popup
          ? `${config.APP_PUBLIC_URL}/connections/complete?${error ? "error=" + encodeURIComponent(error) : "success=true"}`
          : `${config.APP_PUBLIC_URL}/connections?${error ? "error=" + encodeURIComponent(error) : "connected=" + provider}`,
      );
    }
    if (query.error || !query.code)
      return finish(undefined, "authorization_denied");
    try {
      const customClient = state.encryptedClientCredentials
        ? (decryptConnectionCredentials(
            state.encryptedClientCredentials,
          ) as OAuthClient)
        : undefined;
      const oauthClient: OAuthClient | undefined =
        customClient ??
        (provider === "slack"
          ? config.SLACK_CLIENT_ID && config.SLACK_CLIENT_SECRET
            ? {
                clientId: config.SLACK_CLIENT_ID,
                clientSecret: config.SLACK_CLIENT_SECRET,
              }
            : undefined
          : config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET
            ? {
                clientId: config.GOOGLE_CLIENT_ID,
                clientSecret: config.GOOGLE_CLIENT_SECRET,
              }
            : undefined);
      if (!oauthClient)
        throw new Error("OAuth client credentials are no longer available");
      const exchanged =
        provider === "slack"
          ? await exchangeSlack(query.code, oauthClient)
          : await exchangeGoogle(
              query.code,
              state.codeVerifier ?? "",
              oauthClient,
              provider,
            );
      if (!exchanged.externalAccountId)
        throw new Error("Provider did not return an account identity");
      const connection = await prisma.$transaction(async (tx) => {
        let existing;
        if (state.reconnectConnectionId) {
          await tx.$queryRaw`SELECT "id" FROM "AppConnection" WHERE "id" = ${state.reconnectConnectionId} FOR UPDATE`;
          existing = await tx.appConnection.findFirst({
            where: {
              id: state.reconnectConnectionId,
              userId: state.userId,
              connectorKey: provider,
            },
          });
          if (
            !existing ||
            existing.externalAccountId !== exchanged.externalAccountId
          )
            throw new Error("Reconnect must use the original account");
        }
        const oldCredentials = existing
          ? decryptConnectionCredentials(existing.encryptedCredentials)
          : {};
        const data = {
          encryptedCredentials: encryptConnectionCredentials({
            ...exchanged.credentials,
            refreshToken:
              exchanged.credentials.refreshToken ?? oldCredentials.refreshToken,
            ...(customClient
              ? {
                  oauthClientId: customClient.clientId,
                  oauthClientSecret: customClient.clientSecret,
                }
              : {}),
          }),
          externalAccountId: exchanged.externalAccountId,
          externalAccountName: exchanged.externalAccountName,
          scopes: exchanged.scopes as Prisma.InputJsonValue,
          expiresAt: exchanged.expiresAt,
          status: "ACTIVE" as const,
          lastError: null,
        };
        return existing
          ? tx.appConnection.update({ where: { id: existing.id }, data })
          : tx.appConnection.create({
              data: {
                ...data,
                userId: state.userId,
                connectorKey: provider,
                name: exchanged.externalAccountName,
              },
            });
      });
      return finish(connection.id);
    } catch (error) {
      logger.warn({ err: error, provider }, "OAuth callback failed");
      return finish(undefined, "oauth_exchange_failed");
    }
  }),
);

export const connectionRouter = router;
