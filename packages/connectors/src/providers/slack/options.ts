import { z } from "zod";
import {
  ConnectorOptionsError as HttpError,
  unsupportedResource,
  optionRequest,
  type ConnectionOptionsQuery,
} from "../../shared/options";
import { ProviderApi, ProviderActionError } from "../../shared/http-client";
export async function slackOptions(
  token: string,
  query: ConnectionOptionsQuery,
) {
  const provider = "slack";
  if (
    provider === "slack" &&
    ["slack-messages", "emoji"].includes(query.resource)
  ) {
    try {
      const api = new ProviderApi("slack", token);
      if (query.resource === "emoji") {
        const data = await api.request("emoji.list");
        const builtIn = [
          "100",
          "thumbsup",
          "thumbsdown",
          "heart",
          "tada",
          "eyes",
          "white_check_mark",
          "rocket",
          "fire",
          "clap",
        ];
        return {
          options: Array.from(
            new Set([...builtIn, ...Object.keys(data.emoji ?? {})]),
          )
            .sort()
            .map((value) => ({ value, label: `:${value}:` })),
          nextCursor: null,
        };
      }
      if (!query.channel)
        throw new HttpError(
          400,
          "CHANNEL_REQUIRED",
          "Choose a Slack channel first",
        );
      const data = await api.request(
        "conversations.history",
        "GET",
        undefined,
        {
          channel: query.channel,
          limit: "15",
          ...(query.cursor ? { cursor: query.cursor } : {}),
        },
      );
      const messages = z
        .array(z.object({ ts: z.string(), text: z.string().default("") }))
        .parse(data.messages ?? []);
      return {
        options: messages.map((item) => ({
          value: item.ts,
          label: item.text.slice(0, 160) || "(Message without text)",
          description: `Timestamp: ${item.ts}`,
        })),
        nextCursor: String(data.response_metadata?.next_cursor ?? "") || null,
      };
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(
        400,
        error instanceof ProviderActionError
          ? error.code
          : "SLACK_OPTIONS_FAILED",
        error instanceof ProviderActionError
          ? error.message
          : "Could not load Slack options.",
      );
    }
  }

  if (query.resource !== "channels") return unsupportedResource();
  const url = new URL("https://slack.com/api/conversations.list");
  url.search = new URLSearchParams({
    types: "public_channel,private_channel",
    exclude_archived: "true",
    limit: "200",
    ...(query.cursor ? { cursor: query.cursor } : {}),
  }).toString();
  const body = await optionRequest(url, token, provider);
  if (query.resource === "channels") {
    const parsed = z
      .object({
        channels: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            is_member: z.boolean().optional(),
          }),
        ),
        response_metadata: z
          .object({ next_cursor: z.string().optional() })
          .optional(),
      })
      .parse(body);
    // The bot must already be a member to post with our chat:write scope.
    return {
      options: parsed.channels
        .filter((item) => item.is_member)
        .map((item) => ({ value: item.id, label: `#${item.name}` })),
      nextCursor: parsed.response_metadata?.next_cursor || null,
    };
  }
  return unsupportedResource();
}
