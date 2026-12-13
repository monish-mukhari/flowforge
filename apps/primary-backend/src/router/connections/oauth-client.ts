import { oauthService } from "@repo/connectors/credentials";
import { createHash } from "node:crypto";
import { config } from "../../config";

export type OAuthClient = { clientId: string; clientSecret: string };

export function hashState(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function callbackUrl(provider: string) {
  return `${config.APP_PUBLIC_URL}/api/v1/connections/oauth/${provider}/callback`;
}
export function configuredClient(provider: string): OAuthClient | undefined {
  const family = oauthService(provider)?.family;
  if (!family) return undefined;
  const [clientId, clientSecret] =
    family === "slack"
      ? [config.SLACK_CLIENT_ID, config.SLACK_CLIENT_SECRET]
      : [config.GOOGLE_CLIENT_ID, config.GOOGLE_CLIENT_SECRET];
  return clientId && clientSecret ? { clientId, clientSecret } : undefined;
}
