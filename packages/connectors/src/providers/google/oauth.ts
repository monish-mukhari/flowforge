/** Shared Google OAuth endpoints. Credentials and token storage belong to the host. */
export const googleOAuth = {
  authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth",
  tokenUrl: "https://oauth2.googleapis.com/token",
  userInfoUrl: "https://www.googleapis.com/oauth2/v3/userinfo",
} as const;

export function gmailScopes(
  required: readonly string[],
  granted: readonly string[],
) {
  const write = [...required, ...granted].includes(
    "https://www.googleapis.com/auth/gmail.modify",
  );
  return [
    "openid",
    "email",
    `https://www.googleapis.com/auth/gmail.${write ? "modify" : "readonly"}`,
  ];
}

export const sheetsScopes = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/drive.metadata.readonly",
];

export function driveScopes(
  required: readonly string[],
  granted: readonly string[],
) {
  const allowed = [
    "https://www.googleapis.com/auth/drive.readonly",
    "https://www.googleapis.com/auth/drive.file",
  ];
  const scopes = [...required, ...granted].filter((scope) =>
    allowed.includes(scope),
  );
  return [
    "openid",
    "email",
    ...new Set(scopes.length ? scopes : [allowed[0]!]),
  ];
}
