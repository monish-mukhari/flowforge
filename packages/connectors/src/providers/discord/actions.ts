import { field } from "../../shared/fields";
import { action, message } from "../../shared/token-definition";
export const DISCORD_ACTIONS = [
  action(
    "send_message",
    "Send message",
    "Posts to the webhook channel with mention notifications disabled.",
    [message, field("username", "Display name", { required: false })],
  ),
  action(
    "channel",
    "Get channel details",
    "Read the connected webhook name and channel ID.",
    [],
    true,
  ),
];
