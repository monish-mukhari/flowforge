import { oauthService } from "@repo/connectors/credentials";
import { createHash } from "node:crypto";
import { config } from "../../config";

export type OAuthClient = {
  clientId: string;
  clientSecret: string;
  botToken?: string;
};

export function hashState(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function callbackUrl(provider: string) {
  return `${config.APP_PUBLIC_URL}/api/v1/connections/oauth/${provider}/callback`;
}
export function configuredClient(provider: string): OAuthClient | undefined {
  const family = oauthService(provider)?.family;
  if (!family) return undefined;
  const prefix = family.toUpperCase() as
    | "SLACK"
    | "GOOGLE"
    | "GITHUB"
    | "LINEAR"
    | "TODOIST"
    | "DISCORD"
    | "TELEGRAM"
    | "NOTION";
  const clientId = config[`${prefix}_CLIENT_ID`];
  const clientSecret = config[`${prefix}_CLIENT_SECRET`];
  if (family === "telegram" && !config.TELEGRAM_BOT_TOKEN) return undefined;
  return clientId && clientSecret
    ? {
        clientId,
        clientSecret,
        ...(family === "telegram"
          ? { botToken: config.TELEGRAM_BOT_TOKEN }
          : {}),
      }
    : undefined;
}
