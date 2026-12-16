import type { OAuthProvider } from "@repo/connectors/credentials";
import { exchangeTrello } from "./oauth-trello";
import { exchangeShopify } from "./oauth-stores";
import { Router } from "express";
import { saveAccount } from "./save-account";
import prisma from "@repo/db/client";
import { decryptConnectionCredentials } from "@repo/db/connection-crypto";
import { config } from "../../config";
import { asyncRoute, HttpError } from "../../errors";
import { logger } from "../../logger";
import { providerSchema, callbackSchema } from "./schemas";
import { type OAuthClient, hashState, configuredClient } from "./oauth-client";
import { exchangeSlack, exchangeGoogle } from "./oauth-exchange";
import { exchangeApp } from "./oauth-app-exchange";
import { exchangeTelegram } from "./oauth-telegram";
import { exchangeOpenRouter } from "./oauth-openrouter";
import { exchangeBusiness } from "./oauth-business";
import { isBusiness } from "@repo/connectors/providers/business/services";
import { exchangeNotion } from "./oauth-notion";

async function exchangeCode(
  provider: OAuthProvider,
  code: string,
  verifier: string,
  client: OAuthClient,
  params: Record<string, unknown>,
) {
  switch (provider) {
    case "trello":
      return exchangeTrello(params, client, verifier);
    case "shopify":
      return exchangeShopify(params, client);
    case "slack":
      return exchangeSlack(code, client);
    case "notion":
      return exchangeNotion(code, client);
    case "telegram":
      return exchangeTelegram(code, verifier, client);
    case "gmail":
    case "google-sheets":
    case "google-drive":
    case "google-calendar":
    case "google-docs":
    case "google-forms":
      return exchangeGoogle(code, verifier, client, provider);
    case "woocommerce":
    case "openrouter":
      throw new Error("Provider requires a separate authorization flow.");
    default:
      if (isBusiness(provider))
        return exchangeBusiness(provider, code, verifier, client);
      return exchangeApp(provider, code, verifier, client);
  }
}

export function registerOAuthCallback(router: Router) {
  router.get(
    "/oauth/:provider/callback",
    asyncRoute(async (req, res) => {
      const { provider } = providerSchema.parse(req.params);
      const query = callbackSchema.parse(
        provider === "trello"
          ? { ...req.query, code: req.query.oauth_verifier }
          : req.query,
      );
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
      const finish = async (connectionId?: string, error?: string) => {
        await prisma.oAuthState.update({
          where: { id: state.id },
          data: {
            completedAt: new Date(),
            resultConnectionId: connectionId ?? null,
            resultError: error ?? null,
            encryptedClientCredentials: null,
            codeVerifier: null,
          },
        });
        return res.redirect(
          state.popup
            ? `${config.APP_PUBLIC_URL}/connections/complete?${error ? "error=" + encodeURIComponent(error) : "success=true"}`
            : `${config.APP_PUBLIC_URL}/connections?${error ? "error=" + encodeURIComponent(error) : "connected=" + provider}`,
        );
      };
      if (query.error || !query.code)
        return finish(undefined, "authorization_denied");
      try {
        const customClient = state.encryptedClientCredentials
          ? (decryptConnectionCredentials(
              state.encryptedClientCredentials,
            ) as OAuthClient)
          : undefined;
        if (provider === "openrouter") {
          const grant = await exchangeOpenRouter(
            query.code,
            state.codeVerifier ?? "",
          );
          const connection = await saveAccount(
            state,
            provider,
            grant,
            undefined,
          );
          return finish(connection.id);
        }
        const oauthClient = customClient ?? configuredClient(provider);
        if (!oauthClient)
          throw new Error("OAuth client credentials are no longer available");
        const exchanged = await exchangeCode(
          provider,
          query.code,
          state.codeVerifier ?? "",
          oauthClient,
          req.query,
        );
        const connection = await saveAccount(
          state,
          provider,
          exchanged,
          customClient,
        );
        return finish(connection.id);
      } catch (error) {
        logger.warn({ err: error, provider }, "OAuth callback failed");
        return finish(undefined, "oauth_exchange_failed");
      }
    }),
  );
}
