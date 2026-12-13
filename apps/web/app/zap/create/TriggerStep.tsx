import { useState } from "react";
import { triggerConfigErrors } from "@repo/workflow/triggers";
import type { triggerModel } from "./trigger-model";
import { WebhookTriggerConfiguration } from "../../../components/WebhookTriggerConfiguration";
import { TriggerTest } from "../../../components/TriggerTest";
import { StepWizard } from "../../../components/StepWizard";
import { SheetsTriggerConfiguration } from "../../../components/SheetsTriggerConfiguration";
import { GmailTriggerConfiguration } from "../../../components/GmailTriggerConfiguration";
import { AccountConnection } from "../../../components/AccountConnection";
import type { WizardRecord } from "../../../lib/step-wizard";
import { Select } from "../../../components/Select";
import { AppIcon } from "../../../components/AppIcon";
import type { AppConnection, AppOption } from "../../../lib/types";
import { Field, TextArea } from "./Fields";

export function TriggerStep({
  model,
  trigger,
  triggerMetadata,
  connections,
  setConnections,
  onReset,
  onMetadata,
  changeTriggerEvent,
  record,
  onReview,
  sampleText,
  setSampleText,
  workflowId,
  name,
  setTestDraftId,
}: {
  model: ReturnType<typeof triggerModel>;
  trigger: AppOption;
  triggerMetadata: Record<string, string>;
  connections: AppConnection[];
  setConnections: (accounts: AppConnection[]) => void;
  onReset: () => void;
  onMetadata: (metadata: Record<string, string>) => void;
  changeTriggerEvent: (value: string) => void;
  record: WizardRecord;
  onReview: (value: WizardRecord) => void;
  sampleText: string;
  setSampleText: (value: string) => void;
  workflowId: string | undefined;
  name: string;
  setTestDraftId: (value: string) => void;
}) {
  const [sampleError, setSampleError] = useState("");
  const {
    webhookApp,
    gmailApp,
    sheetsApp,
    accountTrigger,
    selectedTriggerEvent,
    triggerSetupSignature,
    triggerConfigureSignature,
    events,
  } = model;
  const triggerConfigurationErrors = triggerConfigErrors(
    trigger.id,
    triggerMetadata,
  );
  return (
    <StepWizard
      record={record}
      onChange={onReview}
      setupSignature={triggerSetupSignature}
      configureSignature={triggerConfigureSignature}
      setupErrors={[
        ...(selectedTriggerEvent ? [] : ["Choose a trigger event."]),
        ...(accountTrigger &&
        !connections.some(
          (item) =>
            item.id === triggerMetadata.connectionId &&
            item.connectorKey === trigger.id &&
            item.status === "ACTIVE",
        )
          ? ["Connect an account."]
          : []),
      ]}
      configureErrors={triggerConfigurationErrors}
      needsConfigure={
        Boolean(selectedTriggerEvent) &&
        !["catch_raw_hook", "new_label", "new_spreadsheet"].includes(
          selectedTriggerEvent,
        )
      }
      setup={
        <div className="space-y-6">
          <div>
            <span className="mb-2 block text-xs font-medium">
              App <span className="text-accent">*</span>
            </span>
            <div className="flex items-center gap-3 rounded border border-border-strong p-3">
              <AppIcon
                app={
                  webhookApp
                    ? { id: "webhook", name: "Webhooks by FlowForge" }
                    : trigger
                }
              />
              <span className="min-w-0 flex-1 text-sm font-medium">
                {webhookApp ? "Webhooks by FlowForge" : trigger.name}
              </span>
              <button
                type="button"
                className="rounded border border-border px-3 py-1.5 text-xs font-medium text-accent"
                onClick={onReset}
              >
                Change app
              </button>
            </div>
          </div>
          <div>
            <span className="mb-2 block text-xs font-medium">
              Trigger event <span className="text-accent">*</span>
            </span>
            {events ? (
              <Select
                label="Trigger event"
                value={selectedTriggerEvent}
                onChange={changeTriggerEvent}
                options={[...events]}
                placeholder="Choose an event"
                searchable
                pairedChevron
                className="w-full"
              />
            ) : (
              <Select
                label="Trigger event"
                value="schedule"
                options={[{ value: "schedule", label: "Run on a schedule" }]}
                onChange={() => {}}
                pairedChevron
                className="w-full"
              />
            )}
          </div>
          {accountTrigger && (
            <AccountConnection
              provider={trigger.id as "gmail" | "google-sheets"}
              value={triggerMetadata.connectionId || ""}
              connections={connections}
              onUpdated={setConnections}
              onChange={(connectionId) => {
                onMetadata({
                  ...triggerMetadata,
                  connectionId,
                  labelId: "",
                });
              }}
            />
          )}
        </div>
      }
      configure={
        sheetsApp ? (
          <SheetsTriggerConfiguration
            metadata={triggerMetadata}
            onChange={onMetadata}
          />
        ) : gmailApp ? (
          <GmailTriggerConfiguration
            metadata={triggerMetadata}
            onChange={onMetadata}
          />
        ) : webhookApp ? (
          <WebhookTriggerConfiguration
            event={selectedTriggerEvent}
            metadata={triggerMetadata}
            connections={connections}
            onChange={onMetadata}
          />
        ) : (
          <Field
            label="Interval (seconds)"
            value={triggerMetadata.intervalSeconds ?? "60"}
            placeholder="60"
            onChange={(value) => {
              onMetadata({
                ...triggerMetadata,
                intervalSeconds: value,
              });
            }}
          />
        )
      }
      test={(complete) =>
        webhookApp || accountTrigger ? (
          <TriggerTest
            key={triggerConfigureSignature}
            triggerId={
              trigger.id as "webhook" | "polling" | "gmail" | "google-sheets"
            }
            configuration={triggerMetadata}
            workflowId={workflowId}
            name={name}
            onDraft={setTestDraftId}
            onSelect={(sample) => {
              setSampleText(JSON.stringify(sample, null, 2));
              complete("passed", sample);
              setSampleError("");
            }}
          />
        ) : (
          <div className="space-y-4">
            <h3 className="text-sm font-medium">Select schedule test data</h3>
            <p className="text-xs leading-5 text-secondary">
              Prepare representative data for action mapping. This does not
              publish the workflow or wait for a scheduled tick.
            </p>
            <TextArea
              label="Trigger sample (JSON object)"
              value={sampleText}
              onChange={setSampleText}
              placeholder="{}"
            />
            {sampleError && (
              <p role="alert" className="text-xs text-danger">
                {sampleError}
              </p>
            )}
            <button
              type="button"
              className="button button-primary w-full"
              onClick={() => {
                try {
                  const parsed = JSON.parse(sampleText);
                  if (
                    !parsed ||
                    typeof parsed !== "object" ||
                    Array.isArray(parsed)
                  )
                    throw new Error();
                  complete("passed", parsed);
                  setSampleError("");
                } catch {
                  setSampleError("Enter a valid JSON object.");
                }
              }}
            >
              Continue with this sample
            </button>
          </div>
        )
      }
    />
  );
}
