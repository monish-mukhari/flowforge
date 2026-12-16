import type { ActionEvent, EventField } from "../../../types";
import { field } from "../../../shared/fields";
const message = field("messageId", "Message", {
  resource: "messages",
  help: "Choose a message or map its Gmail message ID from an earlier step.",
});
const thread = field("threadId", "Conversation", { resource: "threads" });
const labels = field("labelIds", "Labels", {
  widget: "gmail-labels",
  resource: "labels",
  help: "Add one or more labels. Custom values accept comma-separated IDs or a JSON array.",
});
const body = field("body", "Body", { type: "textarea" });
const subject = field("subject", "Subject");
const recipients: EventField[] = [
  field("to", "To", { required: false }),
  field("cc", "Cc", { required: false }),
  field("bcc", "Bcc", { required: false }),
];
const compose: EventField[] = [
  subject,
  body,
  ...recipients,
  field("bodyType", "Body type", {
    type: "select",
    required: false,
    options: [
      { value: "text", label: "Plain text" },
      { value: "html", label: "HTML" },
    ],
  }),
  field("fromName", "From name", { required: false }),
  field("replyTo", "Reply-to", { required: false }),
];
const gmailWrite = ["https://www.googleapis.com/auth/gmail.modify"];
export const GMAIL_ACTIONS: ActionEvent[] = [
  {
    value: "add_label",
    label: "Add Label to Email",
    description: "Apply selected labels to a message.",
    fields: [labels, message],
    scopes: gmailWrite,
    effect: "Adds the selected labels to the selected real email.",
  },
  {
    value: "archive_email",
    label: "Archive Email",
    description: "Remove a message from the inbox.",
    fields: [message],
    scopes: gmailWrite,
    effect: "Archives the selected real email.",
  },
  {
    value: "create_draft",
    label: "Create Draft",
    description: "Prepare an email without sending it.",
    fields: compose,
    scopes: gmailWrite,
    effect: "Creates a real draft in Gmail; it is not sent.",
  },
  {
    value: "create_draft_reply",
    label: "Create Draft Reply",
    description: "Prepare a reply within an existing conversation.",
    fields: [message, body, ...recipients],
    scopes: gmailWrite,
    effect: "Creates a real draft reply in this conversation.",
  },
  {
    value: "create_label",
    label: "Create Label",
    description: "Create a Gmail label.",
    fields: [field("name", "Label name")],
    scopes: gmailWrite,
    effect: "Creates a real Gmail label.",
  },
  {
    value: "delete_email",
    label: "Delete Email",
    description: "Move a message to Trash.",
    fields: [message],
    scopes: gmailWrite,
    effect: "Moves the selected email to Trash.",
  },
  {
    value: "forward_email",
    label: "Forward Email",
    description:
      "Forward the original email as an .eml attachment, preserving its original files.",
    fields: [
      message,
      field("to", "To"),
      field("body", "Additional message", {
        required: false,
        type: "textarea",
      }),
    ],
    scopes: gmailWrite,
    effect:
      "Forwards a real email, with its contents and attachments, to the configured recipients.",
  },
  {
    value: "get_conversation",
    label: "Get Conversation",
    description: "Read the messages in a conversation.",
    fields: [thread],
    scopes: [],
    readOnly: true,
    effect: "Reads the selected conversation without changing it.",
  },
  {
    value: "remove_thread_label",
    label: "Remove Label From Conversation",
    description: "Remove labels from all messages in a conversation.",
    fields: [labels, thread],
    scopes: gmailWrite,
    effect: "Removes the selected labels from the real conversation.",
  },
  {
    value: "remove_label",
    label: "Remove Label From Email",
    description: "Remove labels from a message.",
    fields: [labels, message],
    scopes: gmailWrite,
    effect: "Removes the selected labels from the selected real email.",
  },
  {
    value: "reply_to_email",
    label: "Reply to Email",
    description: "Send a reply in an existing conversation.",
    fields: [message, body, ...recipients],
    scopes: gmailWrite,
    effect: "Sends a real reply to the conversation.",
  },
  {
    value: "send_email",
    label: "Send Email",
    description: "Compose and send an email from your connected Gmail account.",
    fields: compose,
    scopes: gmailWrite,
    effect: "Sends a real email to the configured recipients.",
  },
  {
    value: "find_email",
    label: "Find Email",
    description: "Find the newest matching email using Gmail search.",
    fields: [
      field("query", "Search query", {
        placeholder: "from:billing@example.com newer_than:7d",
      }),
    ],
    scopes: [],
    readOnly: true,
    effect: "Searches real mail without changing it.",
  },
  {
    value: "get_attachment",
    label: "Get Attachment by Filename",
    description: "Read a named attachment, up to 256 KB, as base64url data.",
    fields: [message, field("filename", "Attachment filename")],
    scopes: [],
    readOnly: true,
    effect: "Reads the matching attachment without changing the email.",
  },
  {
    value: "find_or_send",
    label: "Find or Send Email",
    description:
      "Find matching mail; send a new email only when none is found.",
    fields: [field("query", "Search query"), ...compose],
    scopes: gmailWrite,
    effect: "Searches real mail and sends a real email if no match is found.",
  },
  {
    value: "profile",
    label: "Get mailbox profile",
    description: "Read the connected mailbox address and counts.",
    fields: [],
    scopes: ["https://www.googleapis.com/auth/gmail.readonly"],
    effect: "Reads mailbox information.",
    readOnly: true,
  },
];
