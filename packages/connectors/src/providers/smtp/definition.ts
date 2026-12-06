import { editorErrors } from "./editor";
import { z } from "zod";
import type { ConnectorDefinition } from "../../types";
import { template, optionalConnectionId } from "../../shared/schemas";
export const smtpDefinition: ConnectorDefinition = {
  key: "email",
  editorErrors,
  icon: { name: "email" },
  accountFields: [],
  dependencies: {},
  provider: "smtp",
  version: 1,
  name: "Email (SMTP)",
  description: "Send an email through Mailpit or a reusable SMTP connection.",
  image: "email",
  authType: "OPTIONAL_CONNECTION",
  fields: [
    { key: "connectionId", label: "SMTP connection", type: "connection" },
    {
      key: "email",
      label: "To",
      type: "text",
      required: true,
      placeholder: "{customer.email}",
    },
    {
      key: "subject",
      label: "Subject",
      type: "text",
      placeholder: "FlowForge workflow notification",
    },
    {
      key: "body",
      label: "Message",
      type: "textarea",
      required: true,
      placeholder: "Hi {customer.name}",
    },
  ],
  schema: z
    .object({
      connectionId: optionalConnectionId,
      email: template,
      subject: template.optional(),
      body: template,
    })
    .passthrough(),
};
