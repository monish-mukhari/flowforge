import { tokenDefinition } from "../../shared/token-definition";
import { TELEGRAM_ACTIONS } from "./actions";

export const telegramDefinition = tokenDefinition({
  key: "telegram",
  oauthProvider: "telegram",
  name: "Telegram",
  description: "Sign in to Telegram to receive bot messages and look up chats.",
  actions: TELEGRAM_ACTIONS,
  credential: {
    label: "Telegram bot token",
    help: "Create a bot with @BotFather in Telegram and copy its bot token here. Telegram messaging actions use a bot token. Start a chat with the bot before sending messages.",
    valid: (token) => /^\d+:[\w-]+$/.test(token),
  },
  messageLimit: 4096,
  validateField(item, value) {
    if (item.key === "chatId" && !/^(?:-?\d+|@[\w]+)$/.test(value))
      return ["Enter a numeric chat ID or @channel."];
    return [];
  },
});
