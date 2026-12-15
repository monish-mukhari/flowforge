/** Browser-safe endpoints for Notion's public integration authorization flow. */
export const notionOAuth = {
  authorizationUrl: "https://api.notion.com/v1/oauth/authorize",
  tokenUrl: "https://api.notion.com/v1/oauth/token",
  revokeUrl: "https://api.notion.com/v1/oauth/revoke",
  version: "2026-12-01",
} as const;
