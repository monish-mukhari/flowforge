import { actionEvent } from "@repo/connectors/catalog";
import { signature, type WizardRecord } from "../../../lib/step-wizard";
import type { AppOption } from "../../../lib/types";
import type { MappingSource } from "../../../lib/data-mapping";
import { type DraftAction } from "./draft";

export function actionReviews({
  actions,
  trigger,
  triggerMetadata,
  sampleText,
  triggerComplete,
  wizardRecords,
  solanaWallet,
  pins = {},
}: {
  actions: DraftAction[];
  pins?: Record<number, unknown>;
  trigger: AppOption | undefined;
  triggerMetadata: Record<string, string>;
  sampleText: string;
  triggerComplete: boolean;
  wizardRecords: Record<string, WizardRecord>;
  solanaWallet: { publicKey: string } | null;
}) {
  function setupSignature(action: DraftAction) {
    return signature([
      action.app?.id,
      action.metadata.connectionId,
      action.metadata.event,
      action.app?.id === "ai"
        ? [
            action.metadata.tier,
            action.metadata.provider,
            action.metadata.model,
          ]
        : null,
      action.app?.id === "solana" ? solanaWallet?.publicKey : null,
    ]);
  }
  function configureSignature(index: number) {
    return signature([
      trigger?.id,
      triggerMetadata,
      sampleText,
      actions
        .slice(0, index + 1)
        .map((item, position) => [
          item.app?.id,
          item.metadata,
          !!item.editor?.disabled,
          position < index ? pins[item.key] : undefined,
        ]),
    ]);
  }
  function previousOutputs(index: number) {
    return Object.fromEntries(
      actions.slice(0, index).flatMap((action, position) => {
        if (action.editor?.disabled) return [];
        if (pins[action.key] !== undefined)
          return [[String(position), pins[action.key]]];
        const record = wizardRecords[`action:${action.key}`];
        return record?.outcome === "passed" &&
          record.reviewed === configureSignature(position) &&
          record.output !== undefined
          ? [[String(position), record.output]]
          : [];
      }),
    );
  }
  function mappingSources(index: number): MappingSource[] {
    const outputs = previousOutputs(index);
    return [
      {
        id: "trigger",
        label: `1. ${trigger?.name || "Trigger"}`,
        prefix: "",
        output: triggerComplete ? JSON.parse(sampleText) : undefined,
      },
      ...actions.slice(0, index).map((action, position) => ({
        id: `action:${action.key}`,
        label: `${position + 2}. ${actionEvent(action.app?.id || "", action.metadata)?.label || action.app?.name || "Action"}`,
        prefix: `steps.${position}`,
        output: outputs[String(position)],
      })),
    ];
  }
  return {
    setupSignature,
    configureSignature,
    previousOutputs,
    mappingSources,
  };
}
