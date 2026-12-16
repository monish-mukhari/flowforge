import { createHmac, randomBytes } from "node:crypto";
import {
  encryptConnectionCredentials,
  decryptConnectionCredentials,
} from "@repo/db/connection-crypto";
import { accountProfile } from "@repo/connectors/providers/business/http";
import { type OAuthClient, callbackUrl } from "./oauth-client";
const encode = (s: string) =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (ch) => "%" + ch.charCodeAt(0).toString(16).toUpperCase(),
  );
async function signedRequest(
  endpoint: string,
  client: OAuthClient,
  params: Record<string, string>,
  secret = "",
) {
  const url = "https://trello.com/1/" + endpoint;
  const fields: Record<string, string> = {
    oauth_consumer_key: client.clientId,
    oauth_nonce: randomBytes(24).toString("hex"),
    oauth_timestamp: String(Math.floor(Date.now() / 1000)),
    oauth_signature_method: "HMAC-SHA1",
    oauth_version: "1.0",
    ...params,
  };
  const normalized = Object.keys(fields)
    .sort()
    .map((k) => encode(k) + "=" + encode(fields[k]!))
    .join("&");
  fields.oauth_signature = createHmac(
    "sha1",
    encode(client.clientSecret) + "&" + encode(secret),
  )
    .update("POST&" + encode(url) + "&" + encode(normalized))
    .digest("base64");
  const authorization =
    "OAuth " +
    Object.entries(fields)
      .map(([k, v]) => k + '="' + encode(v) + '"')
      .join(", ");
  const response = await fetch(url, {
    method: "POST",
    headers: { authorization },
    signal: AbortSignal.timeout(10000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("Trello declined authorization.");
  const data = new URLSearchParams(await response.text());
  const token = data.get("oauth_token"),
    tokenSecret = data.get("oauth_token_secret");
  if (!token || !tokenSecret) throw new Error("Trello grant missing.");
  return { token, tokenSecret };
}
export async function trelloStart(client: OAuthClient, state: string) {
  const callback = new URL(callbackUrl("trello"));
  callback.searchParams.set("state", state);
  const grant = await signedRequest("OAuthGetRequestToken", client, {
    oauth_callback: callback.href,
  });
  const url = new URL("https://trello.com/1/OAuthAuthorizeToken");
  url.search = new URLSearchParams({
    oauth_token: grant.token,
    name: "FlowForge",
    scope: "read,write",
    expiration: "never",
  }).toString();
  return { url: url.href, verifier: encryptConnectionCredentials(grant) };
}
export async function exchangeTrello(
  params: Record<string, unknown>,
  client: OAuthClient,
  verifier: string,
) {
  const saved = decryptConnectionCredentials(verifier);
  if (
    !saved.token ||
    params.oauth_token !== saved.token ||
    typeof params.oauth_verifier !== "string"
  )
    throw new Error("Invalid Trello authorization.");
  const grant = await signedRequest(
    "OAuthGetAccessToken",
    client,
    {
      oauth_token: params.oauth_token as string,
      oauth_verifier: params.oauth_verifier,
    },
    String(saved.tokenSecret),
  );
  const accessToken = JSON.stringify({
    appKey: client.clientId,
    grant: grant.token,
  });
  const account = await accountProfile("trello", accessToken);
  return {
    credentials: { accessToken, refreshToken: undefined },
    externalAccountId: account.id,
    externalAccountName: account.name,
    expiresAt: null,
    scopes: ["read", "write"],
  };
}
