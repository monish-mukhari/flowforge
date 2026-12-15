import { z } from "zod";
import { notionOAuth } from "@repo/connectors/providers/notion/oauth";
import { HttpError } from "../../errors";
import { callbackUrl, type OAuthClient } from "./oauth-client";

const grantSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).nullish(),
  token_type: z.literal("bearer"),
  bot_id: z.string().uuid(),
  workspace_id: z.string().uuid(),
  workspace_name: z.string().nullish(),
  owner: z.object({
    type: z.literal("user"),
    user: z.object({ id: z.string().uuid() }),
  }),
  expires_in: z.number().int().positive().optional(),
});

export async function exchangeNotion(code: string, client: OAuthClient) {
  let response: Response;
  try {
    response = await fetch(notionOAuth.tokenUrl, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: {
        authorization: `Basic ${Buffer.from(`${client.clientId}:${client.clientSecret}`).toString("base64")}`,
        accept: "application/json",
        "content-type": "application/json",
        "Notion-Version": notionOAuth.version,
      },
      body: JSON.stringify({
        grant_type: "authorization_code",
        code,
        redirect_uri: callbackUrl("notion"),
      }),
    });
  } catch {
    throw new HttpError(
      400,
      "OAUTH_EXCHANGE_FAILED",
      "Notion authorization could not be completed. Try connecting again.",
    );
  }
  const raw = await response.json().catch(() => null);
  const result = grantSchema.safeParse(raw);
  if (!response.ok || raw?.error || !result.success)
    throw new HttpError(
      400,
      "OAUTH_EXCHANGE_FAILED",
      "Notion did not return a valid workspace authorization. Try connecting again.",
    );
  const grant = result.data;
  return {
    credentials: {
      accessToken: grant.access_token,
      refreshToken: grant.refresh_token ?? undefined,
      tokenType: grant.token_type,
      workspaceId: grant.workspace_id,
      botId: grant.bot_id,
      ownerId: grant.owner.user.id,
    },
    externalAccountId: `${grant.workspace_id}:${grant.owner.user.id}`,
    externalAccountName: grant.workspace_name?.trim() || "Notion workspace",
    scopes: [] as string[],
    // Notion grants may have no expiry. Do not invent an expiration time.
    expiresAt: grant.expires_in
      ? new Date(Date.now() + grant.expires_in * 1000)
      : null,
  };
}
