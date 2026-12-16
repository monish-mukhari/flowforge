import { triggerConfigErrors } from "@repo/workflow/triggers";
import { validateAction } from "../../../lib/builder-validation";
import { ACTION_CATALOG, actionEvent } from "@repo/connectors/catalog";
import type { AppOption } from "../../../lib/types";

export type DraftAction = {
  key: number;
  editor?: import("../../../lib/types").StepEditor;
  app?: AppOption;
  metadata: Record<string, string>;
};
export function actionDescription(
  id: string,
  metadata: Record<string, string>,
) {
  if (ACTION_CATALOG[id])
    return (
      actionEvent(id, metadata)?.description ||
      "Choose an action event and account"
    );
  if (id === "ai")
    return metadata.instructions || "Configure instructions and input";
  if (id === "email")
    return metadata.email
      ? `Send to ${metadata.email}`
      : "Configure recipient and message";
  if (id === "solana")
    return metadata.amount
      ? `Transfer ${metadata.amount} SOL`
      : "Configure wallet and amount";
  if (id === "http")
    return metadata.url
      ? `${metadata.method || "GET"} ${metadata.url}`
      : "Configure an HTTPS request";
  return "Configured action";
}

export function buildPayload(
  name: string,
  trigger: AppOption,
  triggerMetadata: Record<string, string>,
  actions: DraftAction[],
) {
  return {
    name: name.trim(),
    availableTriggerId: trigger.id,
    triggerMetadata,
    actions: actions.map(({ app, metadata, editor }) => {
      if (!app) throw new Error("Choose an app for every action.");
      return {
        availableActionId: app.id,
        actionMetadata: metadata,
        ...(editor ? { editor } : {}),
      };
    }),
  };
}

export function validateDraft(
  name: string,
  trigger: AppOption | undefined,
  triggerMetadata: Record<string, string>,
  actions: DraftAction[],
) {
  const errors: string[] = [];
  if (!name.trim()) errors.push("Give the workflow a name.");
  if (!trigger) errors.push("Choose a trigger.");
  if (trigger) errors.push(...triggerConfigErrors(trigger.id, triggerMetadata));
  if (!actions.length) errors.push("Add at least one action.");
  actions.forEach((action) => errors.push(...validateAction(action)));
  return [...new Set(errors)];
}
