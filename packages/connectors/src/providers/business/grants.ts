import { businessServices, type BusinessKey } from "./services";
type Client = { clientId: string; clientSecret: string };
type Grant =
  | { refresh_token: string }
  | { code: string; redirect_uri: string; verifier: string };

export function grantRequest(key: BusinessKey, client: Client, grant: Grant) {
  const service = businessServices[key];
  const headers: Record<string, string> = {
    accept: "application/json",
    "content-type":
      service.style === "json"
        ? "application/json"
        : "application/x-www-form-urlencoded",
  };
  const values: Record<string, string> = {};
  if (service.style === "basic")
    headers.authorization =
      "Basic " +
      Buffer.from(client.clientId + ":" + client.clientSecret).toString(
        "base64",
      );
  else {
    values.client_id = client.clientId;
    values.client_secret = client.clientSecret;
  }
  if ("code" in grant) {
    values.code = grant.code;
    if (key !== "clickup" && key !== "stripe")
      values.redirect_uri = grant.redirect_uri;
    if (key !== "clickup" && key !== "whatsapp")
      values.grant_type = "authorization_code";
    if (service.pkce) {
      if (!grant.verifier) throw new Error("Missing PKCE verifier.");
      values.code_verifier = grant.verifier;
    }
  } else {
    values.grant_type = "refresh_token";
    values.refresh_token = grant.refresh_token;
  }
  if (key === "razorpay")
    values.mode = process.env.RAZORPAY_MODE === "live" ? "live" : "test";
  return {
    url: service.tokenUrl,
    headers,
    body:
      service.style === "json"
        ? JSON.stringify(values)
        : new URLSearchParams(values),
  };
}
