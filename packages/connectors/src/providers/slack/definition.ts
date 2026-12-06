import type { ConnectorDefinition } from "../../types";
import { SLACK_ACTIONS } from "./actions";
import { slackValidation } from "./validation";
import { eventSchema } from "../../shared/validation";
export const slackDefinition: ConnectorDefinition = {
  key: "slack",
  icon: { src: "/connectors/slack-mark.png" },
  accountFields: ["channel", "timestamp"],
  dependencies: { channel: ["timestamp"] },
  provider: "slack",
  version: 1,
  name: "Slack",
  description: "Post a message with a connected Slack workspace.",
  image: "slack",
  authType: "OAUTH2",
  oauthProvider: "slack",
  fields: [
    {
      key: "connectionId",
      label: "Slack connection",
      type: "connection",
      required: true,
    },
    {
      key: "channel",
      label: "Channel ID",
      type: "text",
      required: true,
      placeholder: "C0123456789",
    },
    {
      key: "text",
      label: "Message",
      type: "textarea",
      required: true,
      placeholder: "New order from {customer.name}",
    },
  ],
  actions: SLACK_ACTIONS,
  validation: slackValidation,
  defaultActionEvent: "send_message",
  schema: eventSchema(SLACK_ACTIONS, slackValidation, "send_message"),
};
