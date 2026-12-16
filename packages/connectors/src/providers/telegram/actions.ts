import { field } from "../../shared/fields";
import { action, message } from "../../shared/token-definition";
const chat = field("chatId", "Chat ID or channel username", {
  required: false,
  help: "Leave blank to use your connected Telegram account. For a group or channel, add the bot and enter its chat ID or @username.",
  placeholder: "-1001234567890 or @channel",
});
export const TELEGRAM_ACTIONS = [
  action(
    "send_message",
    "Send message",
    "Sends a Telegram message as your bot.",
    [chat, message],
  ),
  action(
    "get_chat",
    "Get chat",
    "Reads chat details accessible to your Telegram bot.",
    [chat],
    true,
  ),
  action(
    "member_count",
    "Count chat members",
    "Read the number of members in the selected chat.",
    [chat],
    true,
  ),
];
