import { tokenDefinition } from "../../shared/token-definition";
import { DISCORD_ACTIONS } from "./actions";

export const discordDefinition = tokenDefinition({
  key: "discord",
  name: "Discord",
  description: "Post messages to a Discord channel using a webhook.",
  actions: DISCORD_ACTIONS,
  credential: {
    label: "Discord webhook URL",
    help: "Copy the incoming webhook URL from the channel’s integration settings.",
    valid: (token) =>
      /^https:\/\/discord\.com\/api\/(?:v10\/)?webhooks\/\d+\/[\w-]+$/.test(
        token,
      ),
  },
  messageLimit: 2000,
});
