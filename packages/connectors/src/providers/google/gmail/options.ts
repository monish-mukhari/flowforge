import { z } from "zod";
import {
  ConnectorOptionsError as HttpError,
  unsupportedResource,
  type ConnectionOptionsQuery,
} from "../../../shared/options";

import { GmailClient, GmailError } from "./client";
export async function gmailOptions(
  token: string,
  query: ConnectionOptionsQuery,
) {
  const provider = "gmail";
  if (
    provider === "gmail" &&
    ["messages", "threads"].includes(query.resource)
  ) {
    const client = new GmailClient(token, fetch, AbortSignal.timeout(30000));
    try {
      const listed = z
        .object({
          messages: z.array(z.object({ id: z.string() })).optional(),
          threads: z.array(z.object({ id: z.string() })).optional(),
          nextPageToken: z.string().optional(),
        })
        .parse(
          await client.get(query.resource, {
            maxResults: "5",
            ...(query.cursor ? { pageToken: query.cursor } : {}),
            ...(query.search ? { q: query.search } : {}),
          }),
        );
      const items = listed.messages ?? listed.threads ?? [];
      const options = await Promise.all(
        items.map(async (item) => {
          if (!/^[A-Za-z0-9_-]+$/.test(item.id))
            throw new Error("Invalid resource ID");
          const detail = (await client.get(`${query.resource}/${item.id}`, {
            format: "metadata",
            fields:
              query.resource === "messages"
                ? "id,payload.headers"
                : "id,messages.payload.headers",
          })) as {
            payload?: { headers?: { name: string; value: string }[] };
            messages?: {
              payload?: { headers?: { name: string; value: string }[] };
            }[];
          };
          const headers =
            detail.payload?.headers ??
            detail.messages?.[0]?.payload?.headers ??
            [];
          const subject =
            headers.find((header) => header.name.toLowerCase() === "subject")
              ?.value || "(No subject)";
          return {
            value: item.id,
            label: subject.slice(0, 160),
            description: `ID: ${item.id}`,
          };
        }),
      );
      return { options, nextCursor: listed.nextPageToken || null };
    } catch (error) {
      throw new HttpError(
        400,
        error instanceof GmailError ? error.code : "GMAIL_OPTIONS_FAILED",
        error instanceof GmailError
          ? error.message
          : "Could not load Gmail records. Refresh and try again.",
      );
    }
  }
  if (provider === "gmail" && query.resource === "labels") {
    const labels = await new GmailClient(token).labels().catch((error) => {
      throw new HttpError(
        400,
        error instanceof GmailError ? error.code : "GMAIL_OPTIONS_FAILED",
        error instanceof GmailError
          ? error.message
          : "Could not load Gmail labels. Try again.",
      );
    });
    return {
      options: labels
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((item) => ({ value: item.id, label: item.name })),
      nextCursor: null,
    };
  }
  return unsupportedResource();
}
