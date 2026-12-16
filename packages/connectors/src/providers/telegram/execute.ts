import { tokenRuntime } from "../../shared/token-runtime";
import { telegramDefinition } from "./definition";

export const runtime = tokenRuntime(
  telegramDefinition,
  async ({ token, op, fields: input, request }) => {
    if (op === "member_count") {
      const data = await request({
        url: "https://api.telegram.org/bot" + token + "/getChatMemberCount",
        body: { chat_id: input.chatId },
      });
      if (!data.ok || !Number.isSafeInteger(data.result)) throw new Error();
      return { count: data.result };
    }
    const check = op === "test";
    let body: unknown;
    const url =
      "https://api.telegram.org/bot" +
      token +
      "/" +
      (check ? "getMe" : op === "get_chat" ? "getChat" : "sendMessage");
    if (!check) body = { chat_id: input.chatId, text: input.text };
    const data = await request({ url, body });
    if (data.ok !== true) throw new Error();
    if (check) {
      if (!data.result?.id) throw new Error();
      return { connected: true };
    }
    const r = data.result;
    if (op === "get_chat" && r?.id)
      return {
        chatId: String(r.id),
        type: r.type,
        title: r.title ?? r.first_name ?? "",
        username: r.username ?? "",
      };
    if (r?.message_id === undefined) throw new Error();
    return {
      messageId: r.message_id,
      chatId: String(r.chat.id),
      text: r.text,
    };
  },
);
