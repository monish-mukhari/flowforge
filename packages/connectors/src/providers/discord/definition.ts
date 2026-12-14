import { tokenDefinition } from "../../shared/token-definition";
import { DISCORD_ACTIONS } from "./actions";

export const discordDefinition = tokenDefinition({
  key: "discord",
  oauthProvider: "discord",
  name: "Discord",
  description: "Sign in to Discord and choose a channel for messages.",
  actions: DISCORD_ACTIONS,
  credential: {
    label: "Discord incoming webhook URL",
    help: "Copy the incoming webhook URL from the channel’s integration settings.",
    valid: (token) =>
      /^https:\/\/discord\.com\/api\/(?:v10\/)?webhooks\/\d+\/[\w-]+$/.test(
        token,
      ),
  },
  messageLimit: 2000,
});
