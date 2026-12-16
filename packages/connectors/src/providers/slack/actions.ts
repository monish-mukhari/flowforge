import type { ActionEvent } from "../../types";
import { field } from "../../shared/fields";
const channel = field("channel", "Channel", { resource: "channels" });
const slackMessage = field("timestamp", "Message", {
  resource: "slack-messages",
});
const reaction = field("reaction", "Reaction", {
  resource: "emoji",
  help: "Use an emoji name such as thumbsup, without colons.",
});
const slackScopes = ["chat:write", "channels:read", "groups:read"];
export const SLACK_ACTIONS: ActionEvent[] = [
  {
    value: "send_message",
    label: "Send Channel Message",
    description: "Post a message to a channel the app has joined.",
    fields: [channel, field("text", "Message", { type: "textarea" })],
    scopes: slackScopes,
    effect: "Posts a real message in the selected Slack channel.",
  },
  {
    value: "reply_thread",
    label: "Reply to Message",
    description: "Post a reply in an existing message thread.",
    fields: [
      channel,
      slackMessage,
      field("text", "Reply", { type: "textarea" }),
    ],
    scopes: [...slackScopes, "channels:history", "groups:history"],
    effect: "Posts a real Slack thread reply.",
  },
  {
    value: "add_reaction",
    label: "Add Reaction",
    description: "React to an existing message.",
    fields: [channel, slackMessage, reaction],
    scopes: [
      ...slackScopes,
      "channels:history",
      "groups:history",
      "reactions:write",
      "emoji:read",
    ],
    effect: "Adds a real reaction to the selected Slack message.",
  },
  {
    value: "remove_reaction",
    label: "Remove Reaction",
    description: "Remove the app's reaction from a message.",
    fields: [channel, slackMessage, reaction],
    scopes: [
      ...slackScopes,
      "channels:history",
      "groups:history",
      "reactions:write",
      "emoji:read",
    ],
    effect: "Removes the app's reaction from the selected Slack message.",
  },
  {
    value: "update_message",
    label: "Update Message",
    description: "Edit a message originally posted by this app.",
    fields: [
      channel,
      slackMessage,
      field("text", "Message", { type: "textarea" }),
    ],
    scopes: [...slackScopes, "channels:history", "groups:history"],
    effect: "Edits the selected real Slack message if this app owns it.",
  },
  {
    value: "delete_message",
    label: "Delete Message",
    description: "Delete a message originally posted by this app.",
    fields: [channel, slackMessage],
    scopes: [...slackScopes, "channels:history", "groups:history"],
    effect: "Deletes the selected real Slack message if this app owns it.",
  },
  {
    value: "workspace",
    label: "Get workspace details",
    description: "Read the authenticated workspace and user IDs.",
    fields: [],
    scopes: [],
    effect: "Reads Slack workspace identity.",
    readOnly: true,
  },
];
