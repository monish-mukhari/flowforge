import { oauthService } from "@repo/connectors/credentials";
import { tokenCredential } from "@repo/connectors/token-connections";
import { HttpError } from "../../errors";
import { type OAuthClient, callbackUrl } from "./oauth-client";

export async function exchangeApp(
  provider: "github" | "linear" | "todoist" | "discord",
  code: string,
  verifier: string,
  client: OAuthClient,
) {
  const response = await fetch(oauthService(provider)!.tokenUrl, {
    method: "POST",
    signal: AbortSignal.timeout(10000),
    headers: {
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: client.clientId,
      client_secret: client.clientSecret,
      code,
      code_verifier: verifier,
      grant_type: "authorization_code",
      redirect_uri: callbackUrl(provider),
    }),
  });
  const body = (await response.json()) as Record<string, unknown>;
  if (
    !response.ok ||
    body.error ||
    typeof body.access_token !== "string" ||
    !body.access_token
  )
    throw new HttpError(
      400,
      "OAUTH_EXCHANGE_FAILED",
      `${provider} rejected the authorization code`,
    );
  const headers = {
    authorization: `Bearer ${body.access_token}`,
    accept: "application/json",
    "content-type": "application/json",
  };
  const profileResponse = await fetch(
    provider === "todoist"
      ? "https://api.todoist.com/api/v1/sync"
      : oauthService(provider)!.testUrl,
    {
      signal: AbortSignal.timeout(10000),
      headers,
      ...(provider === "linear"
        ? {
            method: "POST",
            body: JSON.stringify({
              query: "query { viewer { id name email } }",
            }),
          }
        : provider === "todoist"
          ? {
              method: "POST",
              headers: {
                ...headers,
                "content-type": "application/x-www-form-urlencoded",
              },
              body: new URLSearchParams({
                sync_token: "*",
                resource_types: JSON.stringify(["user"]),
              }),
            }
          : {}),
    },
  );
  const profile = await profileResponse.json();
  if (provider === "discord") {
    const webhook = body.webhook as
      | { id?: string; token?: string; channel_id?: string; name?: string }
      | undefined;
    const webhookUrl = `https://discord.com/api/webhooks/${webhook?.id}/${webhook?.token}`;
    if (
      !profileResponse.ok ||
      !profile.id ||
      !webhook?.channel_id ||
      !tokenCredential("discord").valid(webhookUrl)
    )
      throw new HttpError(
        400,
        "OAUTH_WEBHOOK_REQUIRED",
        "Choose a Discord channel and allow webhook access.",
      );
    return {
      credentials: {
        accessToken: body.access_token,
        refreshToken: body.refresh_token,
        tokenType: body.token_type,
        webhookUrl,
      },
      externalAccountId: `${profile.id}:${webhook.channel_id}`,
      externalAccountName: `${profile.global_name ?? profile.username ?? "Discord"} — ${webhook.name ?? "channel"} (${webhook.channel_id})`,
      scopes: String(body.scope ?? "")
        .split(/[ ,]+/)
        .filter(Boolean),
      expiresAt:
        typeof body.expires_in === "number"
          ? new Date(Date.now() + body.expires_in * 1000)
          : null,
    };
  }
  const account =
    provider === "linear"
      ? profile.data?.viewer
      : provider === "todoist"
        ? profile.user
        : profile;
  if (!profileResponse.ok || profile.errors?.length || !account?.id)
    throw new HttpError(
      400,
      "OAUTH_PROFILE_FAILED",
      `${provider} did not return an account identity`,
    );
  return {
    credentials: {
      accessToken: body.access_token,
      refreshToken: body.refresh_token,
      tokenType: body.token_type,
    },
    externalAccountId: String(account.id),
    externalAccountName: String(
      account.login ??
        account.email ??
        account.name ??
        account.full_name ??
        provider,
    ),
    scopes:
      typeof body.scope === "string"
        ? body.scope.split(/[ ,]+/).filter(Boolean)
        : oauthService(provider)!.scopes([], []),
    expiresAt:
      typeof body.expires_in === "number"
        ? new Date(Date.now() + body.expires_in * 1000)
        : null,
  };
}
