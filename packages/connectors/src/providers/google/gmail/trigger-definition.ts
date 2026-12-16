import { z } from "zod";
export const GMAIL_EVENTS = [
  {
    value: "new_attachment",
    label: "New Attachment",
    kind: "Polling",
    description:
      "Triggers for attachment metadata on newly received emails. Each attachment becomes a separate record.",
  },
  {
    value: "new_conversation",
    label: "New Conversation",
    kind: "Polling",
    description:
      "Triggers once when a new conversation begins. Replies to an existing conversation do not trigger again.",
  },
  {
    value: "new_email",
    label: "New Email",
    kind: "Polling",
    description:
      "Triggers for a newly received email in the selected mailbox. Moving older mail into a mailbox does not trigger it.",
  },
  {
    value: "new_email_matching_search",
    label: "New Email Matching Search",
    kind: "Polling",
    description:
      "Triggers for newly received mail matching your Gmail search. Use New Labeled Email for older mail labeled later.",
  },
  {
    value: "new_label",
    label: "New Label",
    kind: "Polling",
    description: "Triggers when a new user-created Gmail label appears.",
  },
  {
    value: "new_labeled_conversation",
    label: "New Labeled Conversation",
    kind: "Polling",
    description:
      "Triggers once per conversation when the selected label is newly assigned. Replies do not trigger again.",
  },
  {
    value: "new_labeled_email",
    label: "New Labeled Email",
    kind: "Polling",
    description:
      "Triggers when an email receives the selected label, including a new reply within a labeled conversation.",
  },
  {
    value: "new_starred_email",
    label: "New Starred Email",
    kind: "Polling",
    description:
      "Triggers when you star a message received within the last two days.",
  },
  {
    value: "new_unread",
    label: "New Unread Email",
    kind: "Polling",
    description: "Triggers for new messages still marked unread when checked.",
  },
  {
    value: "new_important",
    label: "New Important Email",
    kind: "Polling",
    description: "Triggers for new messages marked important when checked.",
  },
] as const;
export type GmailEvent = (typeof GMAIL_EVENTS)[number]["value"];
export const gmailConfigSchema = z
  .object({
    event: z.enum([
      "new_attachment",
      "new_conversation",
      "new_email",
      "new_email_matching_search",
      "new_label",
      "new_labeled_conversation",
      "new_labeled_email",
      "new_starred_email",
      "new_unread",
      "new_important",
    ]),
    connectionId: z.string().uuid(),
    labelId: z
      .string()
      .trim()
      .max(200)
      .regex(/^[A-Za-z0-9_-]*$/)
      .default(""),
    search: z.string().trim().max(1000).default(""),
    intervalSeconds: z.coerce.number().int().min(60).max(86400).default(60),
  })
  .superRefine((value, context) => {
    if (value.event === "new_email_matching_search" && !value.search)
      context.addIssue({
        code: "custom",
        path: ["search"],
        message: "Enter a Gmail search query",
      });
    if (
      ["new_labeled_email", "new_labeled_conversation"].includes(value.event) &&
      !value.labelId
    )
      context.addIssue({
        code: "custom",
        path: ["labelId"],
        message: "Choose a label for this event",
      });
  });
export type GmailConfig = z.output<typeof gmailConfigSchema>;
