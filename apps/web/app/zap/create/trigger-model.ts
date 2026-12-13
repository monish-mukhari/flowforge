import { WEBHOOK_EVENTS, triggerEvent } from "@repo/workflow/triggers";
import { SHEETS_TRIGGERS } from "@repo/connectors/providers/google/sheets/trigger-definition";
import { GMAIL_EVENTS } from "@repo/connectors/providers/google/gmail/trigger-definition";
import { signature } from "../../../lib/step-wizard";
import type { AppOption } from "../../../lib/types";

export function triggerModel(
  trigger: AppOption | undefined,
  metadata: Record<string, string>,
) {
  const selectedTriggerEvent = trigger
    ? triggerEvent(trigger.id, metadata)
    : "";
  const webhookApp = trigger?.id === "webhook" || trigger?.id === "polling";
  const sheetsApp = trigger?.id === "google-sheets";
  const gmailApp = trigger?.id === "gmail";
  const accountTrigger = gmailApp || sheetsApp;
  const events = sheetsApp
    ? SHEETS_TRIGGERS
    : gmailApp
      ? GMAIL_EVENTS
      : webhookApp
        ? WEBHOOK_EVENTS
        : undefined;
  const triggerTitle = events
    ? events.find((item) => item.value === selectedTriggerEvent)?.label ||
      "Select the event"
    : trigger?.name || "Choose an app";
  return {
    selectedTriggerEvent,
    webhookApp,
    sheetsApp,
    gmailApp,
    accountTrigger,
    triggerTitle,
    events,
    triggerConfigureSignature: signature([trigger?.id, metadata]),
    triggerSetupSignature: signature([
      trigger?.id,
      selectedTriggerEvent,
      ...(accountTrigger ? [metadata.connectionId] : []),
    ]),
  };
}
