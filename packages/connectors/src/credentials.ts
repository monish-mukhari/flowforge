/** Browser-safe credential discovery. The hosts own secrets and OAuth state. */
import {
  googleOAuth,
  gmailScopes,
  sheetsScopes,
} from "./providers/google/oauth";

export type OAuthService = {
  family: "google" | "slack";
  authorizationUrl: string;
  tokenUrl: string;
  testUrl: string;
  scopes: (required: readonly string[], granted: readonly string[]) => string[];
};

const services: Readonly<Record<string, OAuthService>> = {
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
