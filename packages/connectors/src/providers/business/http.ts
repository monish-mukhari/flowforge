import { storeBase } from "./stores";
import { ProviderActionError } from "../../shared/http-client";
import { businessServices, type BusinessKey } from "./services";
export type RecordData = Record<string, unknown>;
export function object(value: unknown): RecordData {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as RecordData)
    : {};
}
export async function businessRequest(
  key: BusinessKey,
  token: string,
  path: string,
  options: {
    body?: unknown;
    method?: string;
    signal?: AbortSignal;
    write?: boolean;
    region?: string;
  } = {},
): Promise<RecordData> {
  const service = businessServices[key];
  const { method = "GET", body, signal, write, region } = options;
  if (region && !(key === "mailchimp" && /^us\d{1,3}$/.test(region)))
    throw new Error("Unexpected API region.");
  const base =
    key === "shopify" || key === "woocommerce"
      ? storeBase(key)
      : region
        ? "https://" + region + ".api.mailchimp.com/3.0/"
        : service.api;
  const url = new URL(path, base);
  if (!url.href.startsWith(base)) throw new Error("Invalid service path.");
  const authHeaders: Record<string, string> = {};
  if (key === "trello") {
    const { appKey, grant } = JSON.parse(token);
    authHeaders.authorization =
      'OAuth oauth_consumer_key="' +
      encodeURIComponent(appKey) +
      '", oauth_token="' +
      encodeURIComponent(grant) +
      '"';
  } else if (key === "shopify" || key === "woocommerce") {
    const saved = JSON.parse(token);
    if (saved.base !== base || !saved.grant)
      throw new Error("Store changed. Reconnect the store.");
    if (key === "shopify") authHeaders["X-Shopify-Access-Token"] = saved.grant;
    else authHeaders.authorization = "Basic " + saved.grant;
  } else
    authHeaders.authorization =
      (key === "clickup" ? "" : key === "mailchimp" ? "OAuth " : "Bearer ") +
      token;
  try {
    const response = await fetch(url, {
      method,
      redirect: "error",
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(12000)])
        : AbortSignal.timeout(12000),
      headers: {
        ...authHeaders,
        accept: "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 401 || response.status === 403)
        throw new ProviderActionError(
          "Check the connection and provider permissions.",
          "CONNECTION_PERMISSIONS_REQUIRED",
        );
      if (write && response.status >= 500) throw new Error();
      throw new ProviderActionError(
        "Provider rejected the request (HTTP " + response.status + ").",
      );
    }
    if (
      response.status === 204 ||
      (response.status === 202 && key === "outlook")
    )
      return { accepted: true };
    const reader = response.body?.getReader();
    if (!reader) throw new Error();
    const chunks: Uint8Array[] = [];
    let length = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      length += part.value.byteLength;
      if (length > 256000) {
        await reader.cancel();
        throw new Error();
      }
      chunks.push(part.value);
    }
    // Provider payloads can contain temporary download grants or payment secrets.
    const data: unknown = JSON.parse(
      Buffer.concat(chunks).toString("utf8"),
      (field, value: unknown) => {
        if (
          [
            "access_token",
            "refresh_token",
            "client_secret",
            "@microsoft.graph.downloadUrl",
            "@odata.nextLink",
          ].includes(field)
        )
          return undefined;
        return value;
      },
    );
    if (!data || typeof data !== "object") throw new Error();
    return Array.isArray(data) ? { items: data } : object(data);
  } catch (error) {
    if (error instanceof ProviderActionError) throw error;
    throw new ProviderActionError(
      write
        ? "Write outcome unknown. Check the provider before retrying."
        : "Could not read a bounded provider response.",
      write ? "PROVIDER_WRITE_UNCERTAIN" : "PROVIDER_UNAVAILABLE",
    );
  }
}
export async function accountProfile(
  key: BusinessKey,
  token: string,
  grant: RecordData = {},
) {
  const service = businessServices[key];
  if (key === "shopify") {
    const data = await businessRequest(key, token, "graphql.json", {
      method: "POST",
      body: { query: "{shop{id name}}" },
    });
    const shop = object(object(data.data).shop);
    if (!shop.id) throw new Error("Missing store.");
    return { id: String(shop.id), name: String(shop.name) };
  }
  const data = await businessRequest(
    key,
    token,
    service.profile,
    key === "dropbox" ? { method: "POST", body: null } : {},
  );
  if (key === "woocommerce")
    return {
      id: storeBase(key),
      name: "WooCommerce " + new URL(storeBase(key)).hostname,
    };
  if (key === "supabase") {
    const org = object(Array.isArray(data.items) ? data.items[0] : undefined);
    if (!org.id) throw new Error("No authorized organization.");
    return { id: String(org.id), name: String(org.name ?? org.id) };
  }
  const envelopes: Partial<Record<BusinessKey, string>> = {
    asana: "data",
    clickup: "user",
    calendly: "resource",
    mailchimp: "login",
  };
  const envelope = envelopes[key];
  const profile = envelope ? object(data[envelope]) : data;
  let id =
    profile.gid ??
    profile.id ??
    profile.ID ??
    profile.account_id ??
    profile.uri;
  switch (key) {
    case "razorpay":
      id = grant.razorpay_account_id ?? grant.merchant_id;
      break;
    case "jira":
      id = (await businessRequest(key, token, "me")).account_id;
      break;
    case "mailchimp":
      id = profile.login_id ?? profile.id;
      break;
    case "hubspot":
      id = data.portalId ?? grant.hub_id;
      break;
  }
  if (!id && key !== "razorpay")
    throw new Error("No account identity returned.");
  return {
    id: String(id ?? ""),
    name: String(
      profile.displayName ??
        profile.email ??
        profile.username ??
        object(profile.name).display_name ??
        profile.name ??
        profile.user_email ??
        profile.display_name ??
        id ??
        key,
    ).slice(0, 160),
  };
}
