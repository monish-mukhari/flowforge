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
import { exchangeNotion } from "./oauth-notion";

export function registerOAuthCallback(router: Router) {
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
        const oauthClient = customClient ?? configuredClient(provider);
        if (!oauthClient)
          throw new Error("OAuth client credentials are no longer available");
        const exchanged =
          provider === "slack"
            ? await exchangeSlack(query.code, oauthClient)
            : provider === "gmail" ||
                provider === "google-sheets" ||
                provider === "google-drive"
              ? await exchangeGoogle(
                  query.code,
                  state.codeVerifier ?? "",
                  oauthClient,
                  provider,
                )
              : provider === "notion"
                ? await exchangeNotion(query.code, oauthClient)
                : provider === "telegram"
                  ? await exchangeTelegram(
                      query.code,
                      state.codeVerifier ?? "",
                      oauthClient,
                    )
                  : await exchangeApp(
                      provider,
                      query.code,
                      state.codeVerifier ?? "",
                      oauthClient,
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
