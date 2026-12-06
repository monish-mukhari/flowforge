import { z } from "zod";
export class ConnectorOptionsError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
export const connectionOptionsQuery = z
  .object({
    resource: z.string().regex(/^[a-z][a-z0-9-]{0,99}$/),
    sheetId: z
      .string()
      .regex(/^\d{1,10}$/)
      .optional(),
    channel: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,100}$/)
      .optional(),
    search: z.string().max(1000).optional(),
    cursor: z.string().max(2000).optional(),
    spreadsheetId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,200}$/)
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (value.resource === "worksheets" && !value.spreadsheetId)
      ctx.addIssue({
        code: "custom",
        path: ["spreadsheetId"],
        message: "Choose a spreadsheet first",
      });
  });

export type ConnectionOptionsQuery = z.infer<typeof connectionOptionsQuery>;
export type ConnectionOptionsPage = {
  options: { value: string; label: string; description?: string }[];
  nextCursor: string | null;
};
export function unsupportedResource(): never {
  throw new ConnectorOptionsError(
    400,
    "INVALID_RESOURCE",
    "This resource is not supported for the selected app",
  );
}
export async function optionRequest(url: URL, token: string, provider: string) {
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10000),
  });
  const body = await response.json().catch(() => ({}));
  if (response.status === 429 || body.error === "ratelimited")
    throw new ConnectorOptionsError(
      429,
      "PROVIDER_RATE_LIMITED",
      "The app is busy. Wait a moment before refreshing the options.",
    );
  if (
    response.status === 401 ||
    ["invalid_auth", "token_revoked", "token_expired"].includes(body.error)
  )
    throw new ConnectorOptionsError(
      400,
      "CONNECTION_RECONNECT_REQUIRED",
      "Reconnect this account in Setup, then try again.",
    );
  if (response.status === 403 || body.error === "missing_scope")
    throw new ConnectorOptionsError(
      400,
      "CONNECTION_PERMISSIONS_REQUIRED",
      "Reconnect this account to grant access to these options. The provider API must also be enabled for FlowForge.",
    );
  if (!response.ok || (provider === "slack" && body.ok !== true))
    throw new ConnectorOptionsError(
      502,
      "OPTIONS_UNAVAILABLE",
      "Could not load options from the app. Try refreshing or enter a custom value.",
    );
  return body;
}
