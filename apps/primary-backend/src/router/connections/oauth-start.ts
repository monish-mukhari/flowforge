import { requireSetup } from "./setup";
import { openRouterAuthorization } from "./oauth-openrouter";
import { businessAuthorization } from "./oauth-business";
import { isBusiness } from "@repo/connectors/providers/business/services";
import { trelloStart } from "./oauth-trello";
import { storeAuthorization } from "./oauth-stores";
import { oauthService } from "@repo/connectors/credentials";
import { createHash, randomBytes } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import prisma from "@repo/db/client";
import {
  decryptConnectionCredentials,
  encryptConnectionCredentials,
} from "@repo/db/connection-crypto";
import { asyncRoute, HttpError } from "../../errors";
import { authMiddleware } from "../../middleware";
import { connectorContract } from "../../connectors/registry";
import { config } from "../../config";
import { providerSchema, oauthStartSchema } from "./schemas";
import { hashState, callbackUrl, configuredClient } from "./oauth-client";

export function registerOAuthStart(router: Router) {
  router.post(
    "/oauth/:provider/start",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { provider } = providerSchema.parse(req.params);
      requireSetup(provider);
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
      const savedCredentials = reconnectConnection
        ? decryptConnectionCredentials(reconnectConnection.encryptedCredentials)
        : undefined;
      const savedClient =
        typeof savedCredentials?.oauthClientId === "string" &&
        typeof savedCredentials?.oauthClientSecret === "string"
          ? {
              clientId: savedCredentials.oauthClientId,
              clientSecret: savedCredentials.oauthClientSecret,
              ...(provider === "telegram"
                ? { botToken: String(savedCredentials.token ?? "") }
                : {}),
            }
          : undefined;
      const customClient =
        suppliedClient.clientId && suppliedClient.clientSecret
          ? {
              clientId: suppliedClient.clientId,
              clientSecret: suppliedClient.clientSecret,
              ...(provider === "telegram"
                ? {
                    botToken:
                      suppliedClient.botToken ?? config.TELEGRAM_BOT_TOKEN,
                  }
                : {}),
            }
          : savedClient;
      const oauthClient = customClient ?? configuredClient(provider);
      if (
        (provider === "openrouter" || provider === "woocommerce") &&
        customClient
      )
        throw new HttpError(
          400,
          "CLIENT_NOT_USED",
          "This provider does not use custom OAuth clients.",
        );
      if (
        !oauthClient &&
        provider !== "openrouter" &&
        provider !== "woocommerce"
      )
        throw new HttpError(
          503,
          "OAUTH_NOT_CONFIGURED",
          `${definition.name} sign-in is not available yet. Ask your FlowForge administrator to enable it.`,
        );
      const state = randomBytes(32).toString("base64url");
      if (provider === "telegram" && !oauthClient?.botToken)
        throw new HttpError(
          503,
          "OAUTH_NOT_CONFIGURED",
          "Configure the Telegram bot token in Setup before signing in.",
        );
      const verifier = randomBytes(48).toString("base64url");
      await prisma.oAuthState.deleteMany({
        where: { expiresAt: { lte: new Date() } },
      });
      const trello =
        provider === "trello" && oauthClient
          ? await trelloStart(oauthClient, state)
          : null;
      const flow = await prisma.oAuthState.create({
        data: {
          userId: req.userId!,
          connectorKey: provider,
          tokenHash: hashState(state),
          popup: suppliedClient.popup,
          reconnectConnectionId: suppliedClient.reconnectConnectionId,
          codeVerifier: trello
            ? trello.verifier
            : provider !== "slack" && provider !== "notion"
              ? verifier
              : null,
          encryptedClientCredentials: customClient
            ? encryptConnectionCredentials(customClient)
            : null,
          expiresAt: new Date(Date.now() + 10 * 60_000),
        },
      });
      if (trello)
        return res.json({ authorizationUrl: trello.url, flowId: flow.id });
      if (provider === "shopify" || provider === "woocommerce")
        return res.json({
          authorizationUrl: storeAuthorization(
            provider,
            state,
            suppliedClient.popup,
            oauthClient,
          ),
          flowId: flow.id,
        });
      const service = oauthService(provider)!;
      const scopes = service.scopes(
        suppliedClient.requiredScopes,
        z.array(z.string()).catch([]).parse(reconnectConnection?.scopes),
      );
      const authorizationUrl = new URL(service.authorizationUrl);
      if (provider === "openrouter") {
        authorizationUrl.search = openRouterAuthorization(
          state,
          verifier,
        ).toString();
        return res.json({
          authorizationUrl: authorizationUrl.href,
          flowId: flow.id,
        });
      }
      if (!oauthClient) throw new Error("Missing OAuth client.");
      if (provider === "slack") {
        authorizationUrl.search = new URLSearchParams({
          client_id: oauthClient.clientId,
          scope: scopes
            .filter((value) => !value.startsWith("https:"))
            .join(","),
          redirect_uri: callbackUrl(provider),
          state,
        }).toString();
      } else if (service.family === "google") {
        authorizationUrl.search = new URLSearchParams({
          client_id: oauthClient.clientId,
          redirect_uri: callbackUrl(provider),
          response_type: "code",
          access_type: "offline",
          prompt: "consent",
          include_granted_scopes: provider === "gmail" ? "false" : "true",
          scope: scopes.join(" "),
          state,
          code_challenge_method: "S256",
          code_challenge: createHash("sha256")
            .update(verifier)
            .digest("base64url"),
        }).toString();
      }
      if (provider === "notion") {
        authorizationUrl.search = new URLSearchParams({
          client_id: oauthClient.clientId,
          redirect_uri: callbackUrl(provider),
          response_type: "code",
          owner: "user",
          state,
        }).toString();
      } else if (service.family !== "google" && provider !== "slack") {
        authorizationUrl.search = new URLSearchParams({
          client_id: oauthClient.clientId,
          redirect_uri: callbackUrl(provider),
          response_type: "code",
          scope: scopes.join(
            provider === "linear" || provider === "todoist" ? "," : " ",
          ),
          state,
          code_challenge_method: "S256",
          code_challenge: createHash("sha256")
            .update(verifier)
            .digest("base64url"),
        }).toString();
      }
      if (isBusiness(provider))
        businessAuthorization(provider, authorizationUrl);
      if (provider === "telegram")
        authorizationUrl.searchParams.set("nonce", hashState(verifier));
      res.json({
        authorizationUrl: authorizationUrl.toString(),
        flowId: flow.id,
      });
    }),
  );
}
