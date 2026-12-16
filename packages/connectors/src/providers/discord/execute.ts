import { tokenRuntime } from "../../shared/token-runtime";
import { discordDefinition } from "./definition";

export const runtime = tokenRuntime(
  discordDefinition,
  async ({ token, op, fields: input, request }) => {
    if (op === "channel") {
      const data = await request({ url: token });
      return {
        channelId: data.channel_id,
        name: data.name,
        guildId: data.guild_id,
      };
    }
    const check = op === "test";
    let body: unknown;
    const url = token + (check ? "" : "?wait=true");
    if (!check)
      body = {
        content: input.text,
        username: input.username || undefined,
        allowed_mentions: { parse: [] },
      };
    const data = await request({ url, body });
    if (!data.id) throw new Error();
    if (check) return { connected: true };
    return {
      messageId: data.id,
      channelId: data.channel_id,
      text: data.content,
    };
  },
);
