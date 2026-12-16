/** Browser-safe credential discovery. The hosts own secrets and OAuth state. */
import {
  googleOAuth,
  gmailScopes,
  sheetsScopes,
  driveScopes,
} from "./providers/google/oauth";
import { scopesFor } from "./providers/google/workspace/definition";
import {
  businessKeys,
  businessServices,
  type BusinessFamily,
} from "./providers/business/services";
import { notionOAuth } from "./providers/notion/oauth";

export const oauthProviders = [
  ...businessKeys,
  "openrouter",
  "slack",
  "google-sheets",
  "google-drive",
  "google-calendar",
  "google-docs",
  "google-forms",
  "gmail",
  "github",
  "linear",
  "todoist",
  "discord",
  "telegram",
  "notion",
] as const;
export type OAuthProvider = (typeof oauthProviders)[number];
export type OAuthFamily =
  | BusinessFamily
  | "openrouter"
  | "google"
  | "slack"
  | "github"
  | "linear"
  | "todoist"
  | "discord"
  | "telegram"
  | "notion";
export type OAuthService = {
  family: OAuthFamily;
  authorizationUrl: string;
  tokenUrl: string;
  testUrl: string;
  scopes: (required: readonly string[], granted: readonly string[]) => string[];
};

const services: Readonly<Record<string, OAuthService>> = {
  ...businessServices,
  openrouter: {
    family: "openrouter",
    authorizationUrl: "https://openrouter.ai/auth",
    tokenUrl: "https://openrouter.ai/api/v1/auth/keys",
    testUrl: "https://openrouter.ai/api/v1/key",
    scopes: () => [],
  },
  notion: {
    family: "notion",
    authorizationUrl: notionOAuth.authorizationUrl,
    tokenUrl: notionOAuth.tokenUrl,
    testUrl: "https://api.notion.com/v1/users/me",
    // Notion configures capabilities on the public integration, not URL scopes.
    scopes: () => [],
  },
  "google-calendar": {
    family: "google",
    ...googleOAuth,
    testUrl: googleOAuth.userInfoUrl,
    scopes: () => ["openid", "email", ...scopesFor("google-calendar")],
  },
  "google-docs": {
    family: "google",
    ...googleOAuth,
    testUrl: googleOAuth.userInfoUrl,
    scopes: () => ["openid", "email", ...scopesFor("google-docs")],
  },
  "google-forms": {
    family: "google",
    ...googleOAuth,
    testUrl: googleOAuth.userInfoUrl,
    scopes: () => ["openid", "email", ...scopesFor("google-forms")],
  },
  "google-drive": {
    family: "google",
    ...googleOAuth,
    testUrl: googleOAuth.userInfoUrl,
    scopes: driveScopes,
  },
  discord: {
    family: "discord",
    authorizationUrl: "https://discord.com/oauth2/authorize",
    tokenUrl: "https://discord.com/api/oauth2/token",
    testUrl: "https://discord.com/api/v10/users/@me",
    scopes: () => ["identify", "webhook.incoming"],
  },
  telegram: {
    family: "telegram",
    authorizationUrl: "https://oauth.telegram.org/auth",
    tokenUrl: "https://oauth.telegram.org/token",
    testUrl: "https://api.telegram.org",
    scopes: () => ["openid", "profile", "telegram:bot_access"],
  },
  github: {
    family: "github",
    authorizationUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    testUrl: "https://api.github.com/user",
    scopes: () => ["repo"],
  },
  linear: {
    family: "linear",
    authorizationUrl: "https://linear.app/oauth/authorize",
    tokenUrl: "https://api.linear.app/oauth/token",
    testUrl: "https://api.linear.app/graphql",
    scopes: () => ["read", "issues:create"],
  },
  todoist: {
    family: "todoist",
    authorizationUrl: "https://app.todoist.com/oauth/authorize",
    tokenUrl: "https://api.todoist.com/oauth/access_token",
    testUrl: "https://api.todoist.com/api/v1/projects?limit=1",
    scopes: () => ["data:read_write"],
  },
  gmail: {
    family: "google",
    ...googleOAuth,
    testUrl: "https://gmail.googleapis.com/gmail/v1/users/me/profile",
    scopes: gmailScopes,
  },
  "google-sheets": {
    family: "google",
    ...googleOAuth,
    testUrl: googleOAuth.userInfoUrl,
    scopes: () => [...sheetsScopes],
  },
  slack: {
    family: "slack",
    authorizationUrl: "https://slack.com/oauth/v2/authorize",
    tokenUrl: "https://slack.com/api/oauth.v2.access",
    testUrl: "https://slack.com/api/auth.test",
    scopes: (required, granted) =>
      Array.from(
        new Set([
          "chat:write",
          "channels:read",
          "groups:read",
          ...required,
          ...granted,
        ]),
      ),
  },
};

export function oauthService(key: string) {
  return services[key];
}
