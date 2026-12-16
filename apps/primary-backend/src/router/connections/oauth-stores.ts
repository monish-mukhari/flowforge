import { createHmac, timingSafeEqual } from "node:crypto";
import { accountProfile } from "@repo/connectors/providers/business/http";
import {
  shopDomain,
  storeBase,
  wooOrigin,
} from "@repo/connectors/providers/business/stores";
import { callbackUrl, type OAuthClient } from "./oauth-client";
import { config } from "../../config";
export function storeAuthorization(
  provider: "shopify" | "woocommerce",
  state: string,
  popup: boolean,
  client?: OAuthClient,
) {
  if (provider === "woocommerce") {
    const url = new URL(wooOrigin() + "/wc-auth/v1/authorize");
    url.search = new URLSearchParams({
      app_name: "FlowForge",
      scope: "read",
      user_id: state,
      callback_url: callbackUrl(provider),
      return_url:
        config.APP_PUBLIC_URL +
        (popup ? "/connections/complete" : "/connections"),
    }).toString();
    return url.href;
  }
  if (!client) throw new Error("Shopify app is missing.");
  const url = new URL("https://" + shopDomain() + "/admin/oauth/authorize");
  url.search = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: callbackUrl(provider),
    scope: "read_products,read_orders",
    state,
  }).toString();
  return url.href;
}
export async function exchangeShopify(
  params: Record<string, unknown>,
  client: OAuthClient,
) {
  const shop = shopDomain();
  if (
    params.shop !== shop ||
    typeof params.hmac !== "string" ||
    !/^[0-9a-f]{64}$/.test(params.hmac) ||
    typeof params.code !== "string" ||
    Object.values(params).some((v) => typeof v !== "string")
  )
    throw new Error("Invalid shop callback.");
  const message = Object.keys(params)
    .filter((k) => k !== "hmac")
    .sort()
    .map((k) => k + "=" + params[k])
    .join("&");
  if (
    !timingSafeEqual(
      createHmac("sha256", client.clientSecret).update(message).digest(),
      Buffer.from(params.hmac, "hex"),
    )
  )
    throw new Error("Invalid store signature.");
  const res = await fetch("https://" + shop + "/admin/oauth/access_token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_id: client.clientId,
      client_secret: client.clientSecret,
      code: params.code,
    }),
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error("Shopify declined authorization.");
  const data = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
    scope?: string;
  };
  if (!data.access_token) throw new Error("Shopify grant missing.");
  const accessToken = JSON.stringify({
    base: storeBase("shopify"),
    grant: data.access_token,
  });
  const profile = await accountProfile("shopify", accessToken);
  return {
    credentials: { accessToken, refreshToken: undefined },
    externalAccountId: profile.id,
    externalAccountName: profile.name,
    scopes: data.scope?.split(",") ?? [],
    expiresAt: data.expires_in
      ? new Date(Date.now() + data.expires_in * 1000)
      : null,
  };
}
