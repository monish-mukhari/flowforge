import { createPublicKey } from "node:crypto";
import jwt from "jsonwebtoken";
import { HttpError } from "../../errors";
import { callbackUrl, hashState, type OAuthClient } from "./oauth-client";

export async function exchangeTelegram(
  code: string,
  verifier: string,
  client: OAuthClient,
) {
  if (!client.botToken)
    throw new HttpError(
      503,
      "OAUTH_NOT_CONFIGURED",
      "Configure the Telegram bot token before signing in.",
    );
  const response = await fetch("https://oauth.telegram.org/token", {
    method: "POST",
    signal: AbortSignal.timeout(10000),
    headers: {
      authorization: `Basic ${Buffer.from(`${client.clientId}:${client.clientSecret}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: client.clientId,
      code,
      code_verifier: verifier,
      grant_type: "authorization_code",
      redirect_uri: callbackUrl("telegram"),
    }),
  });
  const body = await response.json();
  if (!response.ok || typeof body.id_token !== "string")
    throw new HttpError(
      400,
      "OAUTH_EXCHANGE_FAILED",
      "Telegram rejected the authorization code",
    );
  const decoded = jwt.decode(body.id_token, { complete: true });
  if (
    !decoded ||
    decoded.header.alg !== "RS256" ||
    typeof decoded.header.kid !== "string"
  )
    throw new HttpError(
      400,
      "OAUTH_IDENTITY_INVALID",
      "Telegram must use the default RS256 signing algorithm.",
    );
  const keysResponse = await fetch(
    "https://oauth.telegram.org/.well-known/jwks.json",
    { signal: AbortSignal.timeout(10000) },
  );
  const jwks = await keysResponse.json();
  const key = Array.isArray(jwks.keys)
    ? jwks.keys.find(
        (item: { kid?: string; kty?: string; use?: string }) =>
          item.kid === decoded.header.kid &&
          item.kty === "RSA" &&
          (!item.use || item.use === "sig"),
      )
    : undefined;
  if (!keysResponse.ok || !key)
    throw new HttpError(
      400,
      "OAUTH_IDENTITY_INVALID",
      "Telegram signing key is unavailable",
    );
  const claims = jwt.verify(
    body.id_token,
    createPublicKey({ key, format: "jwk" }),
    {
      algorithms: ["RS256"],
      issuer: "https://oauth.telegram.org",
      audience: client.clientId,
    },
  );
  if (
    typeof claims === "string" ||
    typeof claims.exp !== "number" ||
    typeof claims.sub !== "string" ||
    !claims.sub ||
    claims.nonce !== hashState(verifier) ||
    !/^\d+$/.test(String(claims.id ?? ""))
  )
    throw new HttpError(
      400,
      "OAUTH_IDENTITY_INVALID",
      "Telegram did not return a valid account identity",
    );
  // Messaging consent is separate from the verified login identity. Users can
  // also grant bot access by opening the bot and pressing Start in Telegram.
  // Do not reject an authenticated account because this optional scope is absent.
  const botResponse = await fetch(
    `https://api.telegram.org/bot${client.botToken}/getMe`,
    { signal: AbortSignal.timeout(10000) },
  );
  const bot = await botResponse.json();
  if (
    !botResponse.ok ||
    bot.ok !== true ||
    String(bot.result?.id) !== client.clientId
  )
    throw new HttpError(
      400,
      "TELEGRAM_BOT_MISMATCH",
      "The Telegram bot token must belong to the bot used for sign-in.",
    );
  return {
    credentials: {
      token: client.botToken,
      telegramUserId: String(claims.id),
      telegramBotId: String(bot.result.id),
      refreshToken: undefined,
    },
    externalAccountId: claims.sub,
    externalAccountName: String(
      claims.preferred_username ?? claims.name ?? claims.id,
    ),
    scopes:
      typeof body.scope === "string"
        ? body.scope.split(/[ ,]+/).filter(Boolean)
        : ["openid", "profile"],
    expiresAt: null,
  };
}
