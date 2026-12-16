import { createHash } from "node:crypto";
import {
  businessServices,
  type BusinessKey,
} from "@repo/connectors/providers/business/services";
import { grantRequest } from "@repo/connectors/providers/business/grants";
import { accountProfile } from "@repo/connectors/providers/business/http";
import { callbackUrl, type OAuthClient } from "./oauth-client";

export function businessAuthorization(key: BusinessKey, url: URL) {
  const s = businessServices[key];
  if (!s.pkce) {
    url.searchParams.delete("code_challenge");
    url.searchParams.delete("code_challenge_method");
  }
  if (!s.scopes().length) url.searchParams.delete("scope");
  if (key === "dropbox") url.searchParams.set("token_access_type", "offline");
  if (key === "jira") {
    url.searchParams.set("audience", "api.atlassian.com");
    url.searchParams.set("prompt", "consent");
  }
  if (key === "razorpay") {
    url.searchParams.delete("scope");
    url.searchParams.set("scope[]", "read_only");
  }
  if (key === "whatsapp" && process.env.WHATSAPP_CONFIG_ID) {
    url.searchParams.delete("scope");
    url.searchParams.set("config_id", process.env.WHATSAPP_CONFIG_ID);
    url.searchParams.set("override_default_response_type", "true");
  }
}

export async function exchangeBusiness(
  key: BusinessKey,
  code: string,
  verifier: string,
  client: OAuthClient,
) {
  const { url, headers, body } = grantRequest(key, client, {
    code,
    verifier,
    redirect_uri: callbackUrl(key),
  });
  const response = await fetch(url, {
    method: "POST",
    headers,
    body,
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Provider declined OAuth.");
  const grant = (await response.json()) as Record<string, unknown>;
  const accessToken = grant.access_token;
  if (typeof accessToken !== "string" || !accessToken)
    throw new Error("Missing access token.");
  const account = await accountProfile(key, accessToken, grant);
  if (
    key === "razorpay" &&
    !account.id &&
    typeof grant.public_token === "string"
  ) {
    account.id = createHash("sha256").update(grant.public_token).digest("hex");
    account.name =
      "Razorpay " +
      (process.env.RAZORPAY_MODE === "live" ? "live" : "test") +
      " " +
      account.id.slice(0, 8);
  }
  if (!account.id) throw new Error("Missing account identity.");
  const ttl = Number(grant.expires_in);
  return {
    credentials: {
      accessToken,
      refreshToken:
        typeof grant.refresh_token === "string"
          ? grant.refresh_token
          : undefined,
      tokenType: "Bearer",
    },
    externalAccountId: account.id,
    externalAccountName: account.name,
    scopes:
      typeof grant.scope === "string"
        ? grant.scope.split(/[ ,]+/)
        : Array.isArray(grant.scopes)
          ? grant.scopes
          : [],
    expiresAt:
      ttl > 0 && Number.isFinite(ttl)
        ? new Date(Date.now() + ttl * 1000)
        : null,
  };
}
