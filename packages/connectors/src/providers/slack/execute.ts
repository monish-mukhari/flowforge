import { createHash } from "node:crypto";
import { z } from "zod";
import { identifier } from "../../shared/identifiers";
import { ProviderApi, ProviderActionError } from "../../shared/http-client";
export async function executeSlackAction(
  api: ProviderApi,
  metadata: Record<string, string>,
  idempotencyKey: string,
) {
  if (metadata.event === "workspace") {
    const data = z
      .object({ team: z.string(), team_id: z.string(), user_id: z.string() })
      .parse(await api.request("auth.test", "POST", {}));
    return data;
  }
  const channel = identifier(metadata.channel!);
  const event = metadata.event || "send_message";
  if (event === "send_message" || event === "reply_thread")
    return api.request("chat.postMessage", "POST", {
      channel,
      text: metadata.text,
      client_msg_id: (() => {
        const hash = createHash("sha256").update(idempotencyKey).digest("hex");
        return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
      })(),
      ...(event === "reply_thread"
        ? {
            thread_ts: z
              .string()
              .regex(/^\d+\.\d+$/)
              .parse(metadata.timestamp),
          }
        : {}),
    });
  const timestamp = z
    .string()
    .regex(/^\d+\.\d+$/)
    .parse(metadata.timestamp);
  if (event === "add_reaction" || event === "remove_reaction") {
    const name = z
      .string()
      .regex(/^[A-Za-z0-9_+-]{1,100}$/)
      .parse(metadata.reaction?.replace(/^:|:$/g, ""));
    try {
      return await api.request(
        event === "add_reaction" ? "reactions.add" : "reactions.remove",
        "POST",
        { channel, timestamp, name },
      );
    } catch (error) {
      if (
        error instanceof ProviderActionError &&
        (event === "add_reaction"
          ? error.message.includes("already_reacted")
          : error.message.includes("no_reaction"))
      )
        return { ok: true, alreadyApplied: true };
      throw error;
    }
  }
  if (event === "update_message")
    return api.request("chat.update", "POST", {
      channel,
      ts: timestamp,
      text: metadata.text,
    });
  if (event === "delete_message")
    return api.request("chat.delete", "POST", { channel, ts: timestamp });
  throw new ProviderActionError("Choose a supported Slack action event.");
}
