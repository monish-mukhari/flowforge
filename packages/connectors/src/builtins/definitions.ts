import { z } from "zod";
import type { ConnectorDefinition } from "../types";
import {
  WEBHOOK_EVENTS,
  webhookConfigSchema,
  validatedPollingConfigSchema,
} from "./webhook/trigger-definition";
const base = (key: string, name: string): ConnectorDefinition => ({
  key,
  provider: "builtin",
  version: 1,
  name,
  description: `Built-in ${key} workflow step.`,
  image: key,
  icon: { name: key },
  authType: "NONE",
  fields: [],
  schema: z.record(z.string(), z.unknown()),
});
export const builtinDefinitions: ConnectorDefinition[] = [
  {
    ...base("webhook", "Webhook"),
    triggerOnly: true,
    trigger: {
      events: WEBHOOK_EVENTS,
      schema: webhookConfigSchema,
      defaultEvent: "catch_hook",
    },
  },
  {
    ...base("schedule", "Schedule"),
    triggerOnly: true,
    trigger: {
      events: [
        {
          value: "schedule",
          label: "Schedule",
          description: "Run at a configured interval.",
        },
      ],
      schema: z
        .object({
          intervalSeconds: z.coerce
            .number()
            .int()
            .min(10)
            .max(86400)
            .default(60),
        })
        .passthrough(),
      defaultEvent: "schedule",
    },
  },
  {
    ...base("polling", "Polling"),
    triggerOnly: true,
    trigger: {
      events: [WEBHOOK_EVENTS[2]],
      schema: validatedPollingConfigSchema,
      defaultEvent: "retrieve_poll",
    },
  },
  ...["filter", "branch", "transform", "delay", "loop"].map((key) => ({
    ...base(key, key),
    internal: true,
  })),
];
