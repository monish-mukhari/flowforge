import type { ConnectorDefinition } from "../../../types";

import { GMAIL_ACTIONS } from "./actions";
import { gmailValidation } from "./validation";
import { eventSchema } from "../../../shared/validation";
import { GMAIL_EVENTS, gmailConfigSchema } from "./trigger-definition";
export const gmailDefinition: ConnectorDefinition = {
  key: "gmail",
  icon: { src: "/connectors/gmail.png" },
  accountFields: ["messageId", "threadId", "labelIds"],
  dependencies: {},
  provider: "google",
  version: 1,
  name: "Gmail",
  description: "Send, organize, and find Gmail messages with Google sign-in.",
  image: "gmail",
  authType: "OAUTH2",
  oauthProvider: "gmail",
  fields: [],
  actions: GMAIL_ACTIONS,
  validation: gmailValidation,
  defaultActionEvent: "",
  schema: eventSchema(GMAIL_ACTIONS, gmailValidation, ""),
  trigger: { events: GMAIL_EVENTS, schema: gmailConfigSchema },
};
