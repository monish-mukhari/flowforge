import { googleOAuth } from "@repo/connectors/providers/google/oauth";
import { HttpError } from "../../errors";
import { type OAuthClient, callbackUrl } from "./oauth-client";

export async function exchangeSlack(code: string, client: OAuthClient) {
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

export async function exchangeGoogle(
  code: string,
  codeVerifier: string,
  client: OAuthClient,
  provider:
    | "google-sheets"
    | "gmail"
    | "google-drive"
    | "google-calendar"
    | "google-docs"
    | "google-forms",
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
  const profileResponse = await fetch(googleOAuth.userInfoUrl, {
    signal: AbortSignal.timeout(10000),
    headers: { authorization: `Bearer ${body.access_token}` },
  });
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
