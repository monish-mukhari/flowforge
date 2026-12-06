"use client";

import { Suspense, useEffect, useMemo, useState, type DragEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  WEBHOOK_EVENTS,
  triggerEvent,
  triggerConfigErrors,
} from "@repo/workflow/triggers";
import { WebhookTriggerConfiguration } from "../../../components/WebhookTriggerConfiguration";
import { TriggerTest } from "../../../components/TriggerTest";
import { validateAction } from "../../../lib/builder-validation";
import { StepWizard } from "../../../components/StepWizard";
import { SHEETS_TRIGGERS } from "@repo/connectors/providers/google/sheets/trigger-definition";
import { SheetsTriggerConfiguration } from "../../../components/SheetsTriggerConfiguration";
import { GMAIL_EVENTS } from "@repo/connectors/providers/google/gmail/trigger-definition";
import { GmailTriggerConfiguration } from "../../../components/GmailTriggerConfiguration";
import { AccountConnection } from "../../../components/AccountConnection";
import { ACTION_CATALOG, actionEvent } from "@repo/connectors/catalog";
import { ConnectorEventConfiguration } from "../../../components/ConnectorEventConfiguration";
import { ConnectionResourceField } from "../../../components/ConnectionResourceField";
import { ActionStepTest } from "../../../components/ActionStepTest";
import {
  actionEvents,
  actionSetupErrors,
  invalidateActionReviews,
  signature,
  type WizardRecord,
} from "../../../lib/step-wizard";
import { Select } from "../../../components/Select";
import { JonaConfiguration } from "../../../components/JonaConfiguration";
import { Brand } from "../../../components/Brand";
import { AppIcon } from "../../../components/AppIcon";
import { api, getErrorMessage } from "../../../lib/api";
import type { AppConnection, AppOption, Zap } from "../../../lib/types";
import { insertItem, reorderItem } from "../../../lib/workflow-order";
import { starterTemplates } from "../../../lib/templates";

type DraftAction = {
  key: number;
  app?: AppOption;
  metadata: Record<string, string>;
};
type Selection = { kind: "trigger" } | { kind: "action"; index: number };

function CreateZapContent() {
  const [wizardRecords, setWizardRecords] = useState<
    Record<string, WizardRecord>
  >({});
  const [sampleText, setSampleText] = useState("{}");
  const [sampleError, setSampleError] = useState("");
  const [testDraftId, setTestDraftId] = useState<string>();
  const [name, setName] = useState("Untitled workflow");
  const [triggers, setTriggers] = useState<AppOption[]>([]);
  const [availableActions, setAvailableActions] = useState<AppOption[]>([]);
  const [connections, setConnections] = useState<AppConnection[]>([]);
  const [trigger, setTrigger] = useState<AppOption>();
  const [triggerMetadata, setTriggerMetadata] = useState<
    Record<string, string>
  >({});
  const [actions, setActions] = useState<DraftAction[]>([
    { key: 1, metadata: {} },
  ]);
  const [selection, setSelection] = useState<Selection | null>({
    kind: "trigger",
  });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingMode, setSavingMode] = useState<"draft" | "publish" | null>(
    null,
  );
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get("edit");
  const [dirty, setDirty] = useState(false);
  const [autosaveState, setAutosaveState] = useState<
    "idle" | "saving" | "saved" | "local" | "error"
  >("idle");
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [solanaWallet, setSolanaWallet] = useState<{
    publicKey: string;
    network: string;
  } | null>(null);
  const [walletBusy, setWalletBusy] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setSavingMode(null);
    if (!editId) {
      setName("Untitled workflow");
      setTrigger(undefined);
      setTriggerMetadata({});
      setActions([{ key: Date.now(), metadata: {} }]);
      setSelection({ kind: "trigger" });
      setDirty(false);
      setAutosaveState("idle");
      window.localStorage.removeItem("flowforge:new-workflow-draft");
    }
    Promise.all([
      api.get("/api/v1/trigger/available"),
      api.get("/api/v1/action/available"),
      api.get("/api/v1/user/solana-wallet"),
      api.get("/api/v1/connections"),
      editId ? api.get(`/api/v1/zap/${editId}`) : Promise.resolve(null),
    ])
      .then(
        ([
          triggerResponse,
          actionResponse,
          walletResponse,
          connectionResponse,
          workflowResponse,
        ]) => {
          if (!active) return;
          setTriggers(triggerResponse.data.availableTriggers);
          setAvailableActions(actionResponse.data.availableActions);
          setSolanaWallet(walletResponse.data.wallet);
          setConnections(connectionResponse.data.connections);
          const workflow = workflowResponse?.data.zap as Zap | undefined;
          if (workflow) {
            setName(workflow.name);
            setTrigger(workflow.trigger?.type);
            setTriggerMetadata(
              Object.fromEntries(
                Object.entries(workflow.trigger?.metadata ?? {}).map(
                  ([key, value]) => [
                    key,
                    value && typeof value === "object"
                      ? JSON.stringify(value)
                      : String(value),
                  ],
                ),
              ),
            );
            setActions(
              [...workflow.actions]
                .sort((a, b) => a.sortingOrder - b.sortingOrder)
                .map((action, index) => ({
                  key: index + 1,
                  app: action.type,
                  metadata: Object.fromEntries(
                    Object.entries(action.metadata ?? {}).map(
                      ([key, value]) => [key, String(value)],
                    ),
                  ),
                })),
            );
            setDirty(false);
          } else if (searchParams.get("template")) {
            const template = starterTemplates.find(
              (item) => item.id === searchParams.get("template"),
            );
            if (template) {
              const selectedTrigger =
                triggerResponse.data.availableTriggers.find(
                  (item: AppOption) => item.id === template.trigger,
                );
              if (selectedTrigger) {
                setName(template.name);
                setTrigger(selectedTrigger);
                setTriggerMetadata(template.triggerMetadata ?? {});
                setActions(
                  template.actions.map((action, index) => ({
                    key: Date.now() + index,
                    app: actionResponse.data.availableActions.find(
                      (item: AppOption) => item.id === action.id,
                    ),
                    metadata: { ...action.metadata },
                  })),
                );
                setSelection({ kind: "trigger" });
                setDirty(true);
              }
            }
          }
        },
      )
      .catch((caught) => {
        if (!active) return;
        if (caught.response?.status === 401) router.replace("/login");
        else setError(getErrorMessage(caught));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [editId, router, searchParams]);

  const validationErrors = useMemo(
    () => validateDraft(name, trigger, triggerMetadata, actions),
    [actions, name, trigger, triggerMetadata],
  );

  useEffect(() => {
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [dirty]);

  useEffect(() => {
    if (loading || !dirty) return;
    const timer = window.setTimeout(() => {
      const localDraft = {
        name,
        triggerId: trigger?.id,
        actions: actions.map((action) => ({
          appId: action.app?.id,
          metadata: action.metadata,
        })),
      };
      window.localStorage.setItem(
        editId
          ? `flowforge:workflow-draft:${editId}`
          : "flowforge:new-workflow-draft",
        JSON.stringify(localDraft),
      );
      if (!editId || validationErrors.length) {
        setAutosaveState("local");
        return;
      }
      setAutosaveState("saving");
      void api
        .patch(
          `/api/v1/zap/${editId}`,
          buildPayload(name, trigger!, triggerMetadata, actions),
        )
        .then(() => {
          setDirty(false);
          setAutosaveState("saved");
          window.localStorage.removeItem(`flowforge:workflow-draft:${editId}`);
        })
        .catch(() => setAutosaveState("error"));
    }, 800);
    return () => window.clearTimeout(timer);
  }, [
    actions,
    dirty,
    editId,
    loading,
    name,
    trigger,
    triggerMetadata,
    validationErrors.length,
  ]);

  function updateAction(index: number, next: Partial<DraftAction>) {
    if ("app" in next) {
      const key = actions[index]?.key;
      if (key !== undefined)
        setWizardRecords((previous) => ({
          ...previous,
          [`action:${key}`]: {},
        }));
    }
    setDirty(true);
    setActions((current) =>
      current.map((action, actionIndex) =>
        actionIndex === index ? { ...action, ...next } : action,
      ),
    );
  }

  function insertAction(index: number) {
    setActions((current) => {
      return insertItem(current, index, { key: Date.now(), metadata: {} });
    });
    setSelection({ kind: "action", index });
    setDirty(true);
  }

  function moveDraftAction(from: number, to: number) {
    if (from === to || to < 0 || to >= actions.length) return;
    setActions((current) => {
      return reorderItem(current, from, to);
    });
    setSelection({ kind: "action", index: to });
    setDirty(true);
  }

  useEffect(() => {
    const refresh = () => {
      void api
        .get("/api/v1/connections")
        .then((response) => setConnections(response.data.connections))
        .catch(() => {});
    };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  async function save(mode: "draft" | "publish") {
    if (
      mode === "publish" &&
      actions.some((action) => action.app?.id === "solana") &&
      !solanaWallet
    ) {
      setError("Create your Solana wallet before publishing this workflow.");
      const solanaIndex = actions.findIndex(
        (action) => action.app?.id === "solana",
      );
      setSelection({ kind: "action", index: solanaIndex });
      return;
    }
    if (validationErrors.length) {
      setError(validationErrors.join(" "));
      if (!trigger) setSelection({ kind: "trigger" });
      else {
        const invalidIndex = actions.findIndex(
          (action) => validateAction(action).length > 0,
        );
        if (invalidIndex >= 0)
          setSelection({ kind: "action", index: invalidIndex });
      }
      return;
    }
    if (!trigger) {
      setError("Choose a trigger.");
      setSelection({ kind: "trigger" });
      return;
    }
    setError("");
    if (mode === "publish") {
      const unreviewed = actions.findIndex(
        (action, index) =>
          wizardRecords[`action:${action.key}`]?.reviewed !==
            configureSignature(action, index) ||
          !wizardRecords[`action:${action.key}`]?.outcome,
      );
      if (!triggerComplete || unreviewed >= 0) {
        setError(
          "Complete the trigger sample and each action's Setup, Configure, and Test review before publishing. You can explicitly skip an action test.",
        );
        setSelection(
          !triggerComplete
            ? { kind: "trigger" }
            : { kind: "action", index: unreviewed },
        );
        return;
      }
    }
    setSavingMode(mode);
    try {
      const payload = buildPayload(name, trigger, triggerMetadata, actions);
      const savedId = editId || testDraftId;
      const response = savedId
        ? await api.patch(`/api/v1/zap/${savedId}`, payload)
        : await api.post("/api/v1/zap", payload);
      const workflowId = savedId ?? response.data.zapId;
      if (mode === "publish")
        await api.post(`/api/v1/zap/${workflowId}/publish`);
      setDirty(false);
      window.localStorage.removeItem("flowforge:new-workflow-draft");
      window.localStorage.removeItem(`flowforge:workflow-draft:${workflowId}`);
      router.push(`/zap/${workflowId}`);
    } catch (caught) {
      setError(getErrorMessage(caught));
      setSavingMode(null);
    }
  }

  const selectedAction =
    selection?.kind === "action" ? actions[selection.index] : undefined;

  function chooseTrigger(app: AppOption) {
    setTrigger(app);
    setTriggerMetadata(
      app.id === "schedule"
        ? { intervalSeconds: "60" }
        : app.id === "polling"
          ? { intervalSeconds: "60", method: "GET" }
          : { event: "" },
    );
    setSampleText("{}");
    setWizardRecords((previous) => ({ ...previous, trigger: {} }));
    setDirty(true);
  }

  const selectedTriggerEvent = trigger
    ? triggerEvent(trigger.id, triggerMetadata)
    : "";
  const webhookApp = trigger && ["webhook", "polling"].includes(trigger.id);
  const sheetsApp = trigger?.id === "google-sheets";
  const gmailApp = trigger?.id === "gmail";
  const accountTrigger = gmailApp || sheetsApp;
  const triggerTitle = sheetsApp
    ? SHEETS_TRIGGERS.find((item) => item.value === selectedTriggerEvent)
        ?.label || "Select the event"
    : gmailApp
      ? GMAIL_EVENTS.find((item) => item.value === selectedTriggerEvent)
          ?.label || "Select the event"
      : webhookApp
        ? WEBHOOK_EVENTS.find((item) => item.value === selectedTriggerEvent)
            ?.label || "Select the event"
        : trigger?.name || "Choose an app";
  const triggerSetupSignature = signature([
    trigger?.id,
    selectedTriggerEvent,
    ...(accountTrigger ? [triggerMetadata.connectionId] : []),
  ]);
  const triggerConfigureSignature = signature([trigger?.id, triggerMetadata]);
  const triggerConfigurationErrors = trigger
    ? triggerConfigErrors(trigger.id, triggerMetadata)
    : ["Choose a trigger."];
  const triggerComplete =
    wizardRecords.trigger?.reviewed === triggerConfigureSignature &&
    wizardRecords.trigger?.outcome === "passed" &&
    (() => {
      try {
        return (
          signature(wizardRecords.trigger.output) ===
          signature(JSON.parse(sampleText))
        );
      } catch {
        return false;
      }
    })();
  function changeTriggerEvent(event: string) {
    if (accountTrigger) {
      setTriggerMetadata({
        event,
        connectionId: triggerMetadata.connectionId || "",
        intervalSeconds: "60",
      });
      setSampleText("{}");
      setWizardRecords((previous) => ({ ...previous, trigger: {} }));
      setDirty(true);
      return;
    }
    const id = event === "retrieve_poll" ? "polling" : "webhook";
    setTrigger(
      triggers.find((item) => item.id === id) || {
        id,
        name: "Webhooks by FlowForge",
        image: "",
      },
    );
    setTriggerMetadata(
      event === "retrieve_poll" ? { event, intervalSeconds: "60" } : { event },
    );
    setSampleText("{}");
    setWizardRecords((previous) => ({ ...previous, trigger: {} }));
    setDirty(true);
  }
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
  function configureSignature(action: DraftAction, index: number) {
    return signature([
      trigger?.id,
      triggerMetadata,
      sampleText,
      actions.slice(0, index + 1).map((item) => [item.app?.id, item.metadata]),
    ]);
  }
  function previousOutputs(index: number) {
    return Object.fromEntries(
      actions.slice(0, index).flatMap((action, position) => {
        const record = wizardRecords[`action:${action.key}`];
        return record?.outcome === "passed" &&
          record.reviewed === configureSignature(action, position) &&
          record.output !== undefined
          ? [[String(position), record.output]]
          : [];
      }),
    );
  }
  async function runActionTest(index: number) {
    if (!trigger || !triggerComplete)
      throw new Error(
        "Complete the trigger's Test section and select sample data first.",
      );
    setWizardRecords((previous) =>
      invalidateActionReviews(
        previous,
        actions.slice(index).map((action) => action.key),
      ),
    );
    const sampleData = JSON.parse(sampleText);
    const prefix = actions.slice(0, index + 1);
    if (prefix.some((action) => validateAction(action).length > 0))
      throw new Error(
        "Configure the preceding actions before testing mapped outputs.",
      );
    let workflowId = editId || testDraftId;
    if (!workflowId) {
      const response = await api.post(
        "/api/v1/zap",
        buildPayload(
          name || "Untitled workflow",
          trigger,
          triggerMetadata,
          prefix,
        ),
      );
      workflowId = String(response.data.zapId);
      setTestDraftId(workflowId);
    }
    const action = actions[index]!;
    const response = await api.post(`/api/v1/zap/${workflowId}/test-step`, {
      action: {
        availableActionId: action.app!.id,
        actionMetadata: action.metadata,
      },
      actionIndex: index,
      sampleData,
      previousOutputs: previousOutputs(index),
      liveConfirmed: true,
      requestId: crypto.randomUUID(),
    });
    return { workflowId, runId: String(response.data.run.id) };
  }

  async function createSolanaWallet() {
    setWalletBusy(true);
    try {
      const response = await api.post("/api/v1/user/solana-wallet");
      setSolanaWallet(response.data.wallet);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setWalletBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-background [font-family:var(--font-geist-sans)]">
      <header className="fixed inset-x-0 top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-surface/95 px-4 backdrop-blur-xl sm:px-6">
        <div className="flex items-center gap-4">
          <Brand compact href="/dashboard" />
          <span className="hidden h-6 w-px bg-border-strong sm:block" />
          <button
            onClick={() => router.push("/dashboard")}
            className="hidden text-sm font-medium text-secondary hover:text-foreground sm:block"
          >
            ← Back to workflows
          </button>
        </div>
        <div className="absolute left-1/2 hidden -translate-x-1/2 text-center md:block">
          <input
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setDirty(true);
            }}
            maxLength={120}
            aria-label="Workflow name"
            className="w-64 rounded-md border border-transparent bg-transparent px-2 text-center text-sm font-medium outline-none hover:border-border-strong focus:border-accent"
          />
          <div className="text-xs uppercase tracking-wider text-subtle">
            {autosaveState === "saving"
              ? "Saving…"
              : autosaveState === "saved"
                ? "All changes saved"
                : autosaveState === "local"
                  ? "Saved locally"
                  : autosaveState === "error"
                    ? "Autosave failed"
                    : dirty
                      ? "Unsaved changes"
                      : "Draft"}
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => save("draft")}
            disabled={savingMode !== null || loading}
            className="button button-secondary text-sm disabled:opacity-50"
          >
            {savingMode === "draft" ? "Saving…" : "Save draft"}
          </button>
          <button
            onClick={() => save("publish")}
            disabled={savingMode !== null || loading}
            className="button button-primary text-sm disabled:opacity-50"
          >
            {savingMode === "publish" ? "Publishing…" : "Publish"}
          </button>
        </div>
      </header>

      <section
        className={`grid-canvas min-h-screen px-4 pb-24 pt-24 transition-all ${selection ? "lg:pr-[430px]" : ""}`}
      >
        <div className="mx-auto w-full max-w-xl">
          <div className="mb-8 text-center">
            <span className="border border-border bg-surface rounded-full border-border-strong px-3 py-1.5 text-xs font-medium text-secondary">
              Click a step to configure it
            </span>
          </div>
          <StepCard
            number={1}
            label="Trigger"
            title={trigger ? triggerTitle : "Choose a trigger"}
            description={
              trigger
                ? sheetsApp
                  ? "Starts when Google Sheets finds a matching event"
                  : gmailApp
                    ? "Starts when Gmail finds a matching event"
                    : selectedTriggerEvent === "retrieve_poll"
                      ? "Checks a JSON endpoint for new records"
                      : selectedTriggerEvent === "schedule"
                        ? "Starts on a schedule"
                        : "Starts when your webhook receives data"
                : "Select the event that starts this workflow"
            }
            app={trigger}
            active={selection?.kind === "trigger"}
            complete={triggerComplete}
            onClick={() => setSelection({ kind: "trigger" })}
          />
          <InsertLine onInsert={() => insertAction(0)} />
          {actions.map((action, index) => (
            <div
              key={action.key}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (draggedIndex !== null) moveDraftAction(draggedIndex, index);
                setDraggedIndex(null);
              }}
              className={
                draggedIndex !== null && draggedIndex !== index
                  ? "rounded-lg outline outline-2 outline-offset-4 outline-transparent hover:outline-accent"
                  : ""
              }
            >
              <StepCard
                number={index + 2}
                label="Action"
                title={
                  action.app
                    ? actionEvent(action.app.id, action.metadata)?.label ||
                      (ACTION_CATALOG[action.app.id]
                        ? "Select the event"
                        : action.app.name)
                    : "Choose an action"
                }
                description={
                  action.app
                    ? actionDescription(action.app.id, action.metadata)
                    : "Select what should happen next"
                }
                app={action.app}
                active={
                  selection?.kind === "action" && selection.index === index
                }
                reviewStatus={
                  wizardRecords[`action:${action.key}`]?.reviewed ===
                  configureSignature(action, index)
                    ? wizardRecords[`action:${action.key}`]?.outcome
                    : undefined
                }
                complete={
                  wizardRecords[`action:${action.key}`]?.reviewed ===
                    configureSignature(action, index) &&
                  Boolean(wizardRecords[`action:${action.key}`]?.outcome)
                }
                onClick={() => setSelection({ kind: "action", index })}
                draggable
                onDragStart={(event) => {
                  setDraggedIndex(index);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", String(index));
                }}
                onDragEnd={() => setDraggedIndex(null)}
                onMove={(direction) =>
                  moveDraftAction(index, index + direction)
                }
                onRemove={
                  actions.length > 1
                    ? () => {
                        setActions((current) =>
                          current.filter((_, i) => i !== index),
                        );
                        setSelection(null);
                        setDirty(true);
                      }
                    : undefined
                }
              />
              <InsertLine onInsert={() => insertAction(index + 1)} />
            </div>
          ))}
          {error && (
            <div className="mx-auto mt-8 max-w-md rounded-lg border border-danger-border bg-danger-soft p-4 text-center text-sm font-medium text-danger">
              {error}
            </div>
          )}
        </div>
      </section>

      {selection && (
        <aside className="fixed bottom-0 right-0 top-14 z-30 w-full overflow-y-auto border-l border-border-strong bg-surface shadow-2xl sm:w-[420px]">
          <div className="flex items-center justify-between border-b border-border px-6 py-5">
            <div>
              <div className="text-xs font-medium uppercase tracking-[0.12em] text-subtle">
                {selection.kind === "trigger"
                  ? "Trigger"
                  : `Action ${selection.index + 1}`}
              </div>
              <h2 className="mt-1 text-xl font-medium">
                {selection.kind === "trigger"
                  ? triggerTitle
                  : selectedAction?.app
                    ? actionEvent(
                        selectedAction.app.id,
                        selectedAction.metadata,
                      )?.label ||
                      (ACTION_CATALOG[selectedAction.app.id]
                        ? "Select the event"
                        : selectedAction.app.name)
                    : "Choose an app"}
              </h2>
            </div>
            <button
              onClick={() => setSelection(null)}
              className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-surface-strong"
              aria-label="Close"
            >
              ×
            </button>
          </div>
          {loading && (
            <div className="m-6 h-36 animate-pulse rounded-lg bg-surface-strong" />
          )}
          {!loading && selection.kind === "trigger" && !trigger && (
            <div className="p-6">
              <Chooser
                items={triggers
                  .filter((item) => item.id !== "polling")
                  .map((item) =>
                    item.id === "webhook"
                      ? {
                          ...item,
                          name: "Webhooks by FlowForge",
                          description:
                            "Catch a parsed or raw hook, or poll for new JSON records",
                        }
                      : item,
                  )}
                title="Choose a trigger app"
                onSelect={chooseTrigger}
              />
            </div>
          )}
          {!loading && selection.kind === "trigger" && trigger && (
            <StepWizard
              record={wizardRecords.trigger || {}}
              onChange={(record) =>
                setWizardRecords((previous) => ({
                  ...previous,
                  trigger: record,
                }))
              }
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
                        onClick={() => {
                          setTrigger(undefined);
                          setTriggerMetadata({});
                          setSampleText("{}");
                          setWizardRecords((previous) => ({
                            ...previous,
                            trigger: {},
                          }));
                          setDirty(true);
                        }}
                      >
                        Change app
                      </button>
                    </div>
                  </div>
                  <div>
                    <span className="mb-2 block text-xs font-medium">
                      Trigger event <span className="text-accent">*</span>
                    </span>
                    {webhookApp || accountTrigger ? (
                      <Select
                        label="Trigger event"
                        value={selectedTriggerEvent}
                        onChange={changeTriggerEvent}
                        options={
                          sheetsApp
                            ? [...SHEETS_TRIGGERS]
                            : gmailApp
                              ? [...GMAIL_EVENTS]
                              : [...WEBHOOK_EVENTS]
                        }
                        placeholder="Choose an event"
                        searchable
                        pairedChevron
                        className="w-full"
                      />
                    ) : (
                      <Select
                        label="Trigger event"
                        value="schedule"
                        options={[
                          { value: "schedule", label: "Run on a schedule" },
                        ]}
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
                        setTriggerMetadata({
                          ...triggerMetadata,
                          connectionId,
                          labelId: "",
                        });
                        setDirty(true);
                      }}
                    />
                  )}
                </div>
              }
              configure={
                sheetsApp ? (
                  <SheetsTriggerConfiguration
                    metadata={triggerMetadata}
                    onChange={(metadata) => {
                      setTriggerMetadata(metadata);
                      setDirty(true);
                    }}
                  />
                ) : gmailApp ? (
                  <GmailTriggerConfiguration
                    metadata={triggerMetadata}
                    onChange={(metadata) => {
                      setTriggerMetadata(metadata);
                      setDirty(true);
                    }}
                  />
                ) : webhookApp ? (
                  <WebhookTriggerConfiguration
                    event={selectedTriggerEvent}
                    metadata={triggerMetadata}
                    connections={connections}
                    onChange={(metadata) => {
                      setTriggerMetadata(metadata);
                      setDirty(true);
                    }}
                  />
                ) : (
                  <Field
                    label="Interval (seconds)"
                    value={triggerMetadata.intervalSeconds ?? "60"}
                    placeholder="60"
                    onChange={(value) => {
                      setTriggerMetadata({
                        ...triggerMetadata,
                        intervalSeconds: value,
                      });
                      setDirty(true);
                    }}
                  />
                )
              }
              test={(complete) =>
                webhookApp || accountTrigger ? (
                  <TriggerTest
                    key={triggerConfigureSignature}
                    triggerId={
                      trigger.id as
                        | "webhook"
                        | "polling"
                        | "gmail"
                        | "google-sheets"
                    }
                    configuration={triggerMetadata}
                    workflowId={editId || testDraftId}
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
                    <h3 className="text-sm font-medium">
                      Select schedule test data
                    </h3>
                    <p className="text-xs leading-5 text-secondary">
                      Prepare representative data for action mapping. This does
                      not publish the workflow or wait for a scheduled tick.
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
          )}
          {!loading &&
            selection.kind === "action" &&
            selectedAction &&
            !selectedAction.app && (
              <div className="p-6">
                <Chooser
                  items={availableActions}
                  title="Choose an app"
                  onSelect={(app) =>
                    updateAction(selection.index, {
                      app,
                      metadata: ACTION_CATALOG[app.id]
                        ? { event: "" }
                        : app.id === "http"
                          ? { method: "POST" }
                          : app.id === "ai"
                            ? { tier: "standard", model: "auto" }
                            : {},
                    })
                  }
                />
              </div>
            )}
          {!loading && selection.kind === "action" && selectedAction?.app && (
            <StepWizard
              record={wizardRecords[`action:${selectedAction.key}`] || {}}
              onChange={(record) =>
                setWizardRecords((previous) => ({
                  ...previous,
                  [`action:${selectedAction.key}`]: record,
                }))
              }
              setupSignature={setupSignature(selectedAction)}
              configureSignature={configureSignature(
                selectedAction,
                selection.index,
              )}
              setupErrors={actionSetupErrors(
                selectedAction.app?.id,
                selectedAction.metadata,
                connections,
                solanaWallet,
              )}
              configureErrors={validateAction(selectedAction)}
              setup={
                <>
                  <ActionConfiguration
                    phase="setup"
                    onUseGmail={() => {
                      const app = availableActions.find(
                        (item) => item.id === "gmail",
                      );
                      if (app)
                        updateAction(selection.index, {
                          app,
                          metadata: {
                            event: "send_email",
                            to: selectedAction.metadata.email || "",
                            subject: selectedAction.metadata.subject || "",
                            body: selectedAction.metadata.body || "",
                          },
                        });
                    }}
                    action={selectedAction}
                    connections={connections}
                    onConnectionsChange={setConnections}
                    solanaWallet={solanaWallet}
                    walletBusy={walletBusy}
                    onCreateWallet={createSolanaWallet}
                    onChange={(metadata) =>
                      updateAction(selection.index, { metadata })
                    }
                    onChangeApp={() =>
                      updateAction(selection.index, {
                        app: undefined,
                        metadata: {},
                      })
                    }
                  />
                </>
              }
              configure={
                <ActionConfiguration
                  phase="configure"
                  action={selectedAction}
                  connections={connections}
                  onConnectionsChange={setConnections}
                  solanaWallet={solanaWallet}
                  walletBusy={walletBusy}
                  onCreateWallet={createSolanaWallet}
                  onChange={(metadata) =>
                    updateAction(selection.index, { metadata })
                  }
                  onChangeApp={() =>
                    updateAction(selection.index, {
                      app: undefined,
                      metadata: {},
                    })
                  }
                />
              }
              test={(complete) => (
                <ActionStepTest
                  key={configureSignature(selectedAction, selection.index)}
                  actionId={selectedAction.app!.id}
                  metadata={selectedAction.metadata}
                  sample={(() => {
                    try {
                      return JSON.parse(sampleText);
                    } catch {
                      return {};
                    }
                  })()}
                  previousOutputs={previousOutputs(selection.index)}
                  record={wizardRecords[`action:${selectedAction.key}`] || {}}
                  runTest={() => runActionTest(selection.index)}
                  complete={complete}
                  onFinish={() =>
                    setSelection(
                      selection.index + 1 < actions.length
                        ? { kind: "action", index: selection.index + 1 }
                        : null,
                    )
                  }
                />
              )}
            />
          )}
        </aside>
      )}
    </main>
  );
}

export default function CreateZap() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-background" />}>
      <CreateZapContent />
    </Suspense>
  );
}

function StepCard({
  number,
  label,
  title,
  description,
  app,
  active,
  complete,
  reviewStatus,
  onClick,
  onRemove,
  draggable = false,
  onDragStart,
  onDragEnd,
  onMove,
}: {
  number: number;
  label: string;
  title: string;
  description: string;
  app?: AppOption;
  active: boolean;
  complete: boolean;
  reviewStatus?: "passed" | "skipped";
  onClick: () => void;
  onRemove?: () => void;
  draggable?: boolean;
  onDragStart?: (event: DragEvent<HTMLButtonElement>) => void;
  onDragEnd?: () => void;
  onMove?: (direction: -1 | 1) => void;
}) {
  return (
    <button
      onClick={onClick}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onKeyDown={(event) => {
        if (!onMove || !event.altKey) return;
        if (event.key === "ArrowUp") {
          event.preventDefault();
          onMove(-1);
        }
        if (event.key === "ArrowDown") {
          event.preventDefault();
          onMove(1);
        }
      }}
      className={`soft-shadow relative flex w-full items-center gap-4 rounded-lg border-2 bg-surface p-5 text-left transition ${active ? "border-accent ring-4 ring-accent-soft" : "border-border-strong hover:border-subtle"}`}
      aria-keyshortcuts={draggable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
    >
      {draggable && (
        <span
          className="cursor-grab select-none text-xl leading-none text-subtle active:cursor-grabbing"
          title="Drag to reorder. You can also press Alt + Up or Alt + Down."
          aria-hidden="true"
        >
          ⠿
        </span>
      )}
      <AppIcon app={app} size="lg" />
      <div className="min-w-0 flex-1">
        <div className="text-xs font-medium uppercase tracking-[0.14em] text-subtle">
          {number}. {label}
        </div>
        <div className="mt-1 truncate text-lg font-medium">{title}</div>
        <div className="mt-1 truncate text-sm text-secondary">
          {description}
        </div>
      </div>
      <span
        className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-medium ${complete && reviewStatus !== "skipped" ? "bg-success-soft text-success" : "bg-accent-soft text-accent-ink"}`}
      >
        {complete ? (reviewStatus === "skipped" ? "—" : "✓") : "!"}
      </span>
      {onRemove && (
        <span
          onClick={(event) => {
            event.stopPropagation();
            onRemove();
          }}
          className="border border-border bg-surface absolute -right-3 -top-3 flex h-7 w-7 items-center justify-center rounded-full border-border-strong text-sm text-subtle hover:text-danger"
        >
          ×
        </span>
      )}
    </button>
  );
}

function InsertLine({ onInsert }: { onInsert: () => void }) {
  return (
    <div className="group relative mx-auto flex h-12 w-full items-center justify-center">
      <div className="absolute h-full w-0.5 bg-subtle" />
      <button
        type="button"
        onClick={onInsert}
        className="relative z-10 flex h-7 w-7 items-center justify-center rounded-full border border-subtle bg-surface text-lg leading-none text-secondary opacity-0 shadow-sm transition hover:border-accent hover:text-accent-ink focus:opacity-100 group-hover:opacity-100"
        aria-label="Insert an action here"
      >
        +
      </button>
    </div>
  );
}

function Chooser({
  items,
  selectedId,
  onSelect,
  title,
}: {
  items: AppOption[];
  selectedId?: string;
  onSelect: (app: AppOption) => void;
  title: string;
}) {
  return (
    <div>
      <p className="mb-3 text-sm font-medium">{title}</p>
      <div className="space-y-3">
        {items.map((app) => (
          <button
            key={app.id}
            onClick={() => onSelect(app)}
            className={`flex w-full items-center gap-4 rounded-lg border p-4 text-left hover:bg-background ${selectedId === app.id ? "border-accent bg-accent-soft ring-2 ring-accent-soft" : "border-border-strong"}`}
          >
            <AppIcon app={app} />
            <div>
              <div className="font-medium">{app.name}</div>
              <div className="mt-0.5 text-xs text-subtle">
                {app.description ||
                  (app.id === "webhook"
                    ? "Catch a POST request"
                    : "Configure this action")}
              </div>
            </div>
            {selectedId === app.id && (
              <span className="ml-auto text-accent-ink">✓</span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

function ActionConfiguration({
  action,
  onUseGmail,
  onConnectionsChange,
  phase = "configure",
  connections,
  onChange,
  onChangeApp,
  solanaWallet,
  walletBusy,
  onCreateWallet,
}: {
  action: DraftAction;
  onUseGmail?: () => void;
  onConnectionsChange: (connections: AppConnection[]) => void;
  phase?: "setup" | "configure";
  connections: AppConnection[];
  onChange: (metadata: Record<string, string>) => void;
  onChangeApp: () => void;
  solanaWallet: { publicKey: string; network: string } | null;
  walletBusy: boolean;
  onCreateWallet: () => void;
}) {
  const metadata = action.metadata;
  return (
    <div>
      {phase === "setup" && (
        <div className="mb-6 flex items-center gap-3 rounded-lg border border-border-strong p-3">
          <AppIcon app={action.app} />
          <div className="font-medium">{action.app?.name}</div>
          <button
            onClick={onChangeApp}
            className="ml-auto text-xs font-medium text-accent-ink hover:underline"
          >
            Change
          </button>
        </div>
      )}
      <div>
        {phase === "setup" && (
          <div className="mb-6 space-y-2">
            <span className="block text-xs font-medium">
              Action event <span className="text-accent">*</span>
            </span>
            <Select
              label="Action event"
              value={
                action.app?.id === "http"
                  ? metadata.method || "POST"
                  : ACTION_CATALOG[action.app?.id || ""]
                    ? actionEvent(action.app!.id, metadata)?.value || ""
                    : action.app?.id || ""
              }
              options={
                action.app?.id === "http"
                  ? ["GET", "POST", "PUT", "PATCH", "DELETE"].map((value) => ({
                      value,
                      label: value,
                      description: `Send an HTTP ${value} request`,
                    }))
                  : ACTION_CATALOG[action.app?.id || ""]?.map((event) => ({
                      ...event,
                      group: [
                        "find_email",
                        "find_or_send",
                        "get_attachment",
                      ].includes(event.value)
                        ? "Search"
                        : "Actions",
                    })) || [
                      {
                        value: action.app?.id || "",
                        label:
                          actionEvents[action.app?.id || ""] ||
                          action.app?.name ||
                          "Choose an event",
                      },
                    ]
              }
              placeholder="Choose an event"
              searchable={Boolean(ACTION_CATALOG[action.app?.id || ""])}
              pairedChevron
              onChange={(event) => {
                if (action.app?.id === "http")
                  onChange({
                    ...metadata,
                    method: event,
                    ...(event === "GET" ? { body: "" } : {}),
                  });
                else if (ACTION_CATALOG[action.app?.id || ""])
                  onChange({
                    event,
                    ...(metadata.connectionId
                      ? { connectionId: metadata.connectionId }
                      : {}),
                  });
              }}
              className="w-full"
            />
          </div>
        )}
        {phase === "configure" && (
          <p className="mb-5 text-xs leading-5 text-subtle">
            Use values like{" "}
            <code className="rounded bg-surface-strong px-1">
              {"{customer.email}"}
            </code>{" "}
            to insert data from the webhook payload.
          </p>
        )}
        {action.app?.id === "ai" && (
          <JonaConfiguration
            metadata={metadata}
            onChange={onChange}
            section={phase}
          />
        )}
        {action.app?.id === "email" && (
          <div className="mt-5 space-y-4">
            {phase === "setup" && (
              <div className="space-y-4">
                <div className="rounded-lg border border-border-strong p-4">
                  <p className="text-sm font-medium">
                    Connect your Gmail account
                  </p>
                  <p className="mt-2 text-xs leading-5 text-secondary">
                    Use Google sign-in to send mail, create drafts, manage
                    labels, and search messages with the Gmail app.
                  </p>
                  <button
                    type="button"
                    onClick={onUseGmail}
                    className="button button-primary mt-3 w-full"
                  >
                    Use Gmail with Google sign-in
                  </button>
                </div>
                <p className="text-xs leading-5 text-secondary">
                  Email (SMTP) sends through the default mail server or a saved
                  SMTP account. For Gmail events and Google sign-in, use Gmail
                  above.
                </p>
                <ConnectionSelect
                  connectorKey="email"
                  connections={connections}
                  value={metadata.connectionId || ""}
                  optional
                  onChange={(value) =>
                    onChange({ ...metadata, connectionId: value })
                  }
                />
              </div>
            )}
            {phase === "configure" && (
              <Field
                label="To"
                value={metadata.email || ""}
                placeholder="{customer.email}"
                onChange={(value) => onChange({ ...metadata, email: value })}
              />
            )}
            {phase === "configure" && (
              <Field
                label="Subject (optional)"
                value={metadata.subject || ""}
                placeholder="FlowForge notification"
                onChange={(value) => onChange({ ...metadata, subject: value })}
              />
            )}
            {phase === "configure" && (
              <TextArea
                label="Message"
                value={metadata.body || ""}
                placeholder="Hi {customer.name}, your payment was received."
                onChange={(value) => onChange({ ...metadata, body: value })}
              />
            )}
          </div>
        )}
        {action.app?.id === "solana" && (
          <div className="mt-5 space-y-4">
            {phase === "setup" && (
              <div className="rounded-lg border border-accent-border bg-accent-soft p-4">
                <div className="text-xs font-medium uppercase tracking-[0.12em] text-accent-ink">
                  Solana devnet wallet
                </div>
                {solanaWallet ? (
                  <>
                    <div className="mt-2 break-all font-mono text-xs text-secondary">
                      {solanaWallet.publicKey}
                    </div>
                    <p className="mt-2 text-xs leading-5 text-secondary">
                      This wallet sends the SOL when the webhook runs.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-1 text-xs leading-5 text-secondary">
                      Create your FlowForge devnet wallet before publishing this
                      transfer automation.
                    </p>
                    <button
                      type="button"
                      onClick={onCreateWallet}
                      disabled={walletBusy}
                      className="button button-primary mt-3 disabled:opacity-50"
                    >
                      {walletBusy ? "Creating…" : "Create Solana wallet"}
                    </button>
                  </>
                )}
              </div>
            )}
            {phase === "configure" && (
              <Field
                label="Wallet address"
                value={metadata.address || ""}
                placeholder="{wallet.address}"
                onChange={(value) => onChange({ ...metadata, address: value })}
              />
            )}
            {phase === "configure" && (
              <Field
                label="Amount in SOL"
                value={metadata.amount || ""}
                placeholder="{payment.amount}"
                onChange={(value) => onChange({ ...metadata, amount: value })}
              />
            )}
          </div>
        )}
        {action.app?.id === "http" && (
          <div className="mt-5 space-y-4">
            {phase === "setup" && (
              <ConnectionSelect
                connectorKey="http"
                connections={connections}
                value={metadata.connectionId || ""}
                optional
                onChange={(value) =>
                  onChange({ ...metadata, connectionId: value })
                }
              />
            )}
            {phase === "configure" && (
              <SelectField
                label="Method"
                value={metadata.method || "POST"}
                options={["GET", "POST", "PUT", "PATCH", "DELETE"]}
                onChange={(value) => onChange({ ...metadata, method: value })}
              />
            )}
            {phase === "configure" && (
              <Field
                label="HTTPS URL"
                value={metadata.url || ""}
                placeholder="https://api.example.com/items"
                onChange={(value) => onChange({ ...metadata, url: value })}
              />
            )}
            {phase === "configure" && (
              <TextArea
                label="Headers (JSON)"
                value={metadata.headers || ""}
                placeholder={'{"content-type":"application/json"}'}
                onChange={(value) => onChange({ ...metadata, headers: value })}
              />
            )}
            {phase === "configure" && (
              <TextArea
                label="Body"
                value={metadata.body || ""}
                placeholder={'{"name":"{customer.name}"}'}
                onChange={(value) => onChange({ ...metadata, body: value })}
              />
            )}
          </div>
        )}
        {ACTION_CATALOG[action.app?.id || ""] && (
          <ConnectorEventConfiguration
            app={action.app!.id as "gmail" | "google-sheets" | "slack"}
            phase={phase}
            metadata={metadata}
            connections={connections}
            onUpdated={onConnectionsChange}
            onChange={onChange}
          />
        )}
      </div>
    </div>
  );
}

function ConnectionSelect({
  connectorKey,
  connections,
  value,
  onChange,
  optional = false,
}: {
  connectorKey: string;
  connections: AppConnection[];
  value: string;
  onChange: (value: string) => void;
  optional?: boolean;
}) {
  const matching = connections.filter(
    (connection) =>
      connection.connectorKey === connectorKey &&
      connection.status !== "REVOKED",
  );
  return (
    <label className="block">
      <span className="mb-2 block text-xs font-medium">Connection</span>
      <Select
        label="Connection"
        value={value}
        onChange={onChange}
        className="w-full"
        options={[
          {
            value: "",
            label: optional
              ? "Use default configuration"
              : "Choose a connection",
          },
          ...matching.map((connection) => ({
            value: connection.id,
            label: connection.name,
          })),
        ]}
      />
      {matching.length === 0 && (
        <a
          href="/connections"
          target="_blank"
          rel="noreferrer"
          className="mt-2 inline-block text-xs font-medium text-accent-ink hover:underline"
        >
          Create a {connectorKey} connection
        </a>
      )}
    </label>
  );
}

function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs font-medium">{label}</span>
      <Select
        label={label}
        value={value}
        onChange={onChange}
        className="w-full"
        options={options.map((option) => ({ value: option, label: option }))}
      />
    </label>
  );
}

function Field({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs font-medium">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-lg border border-border-strong px-3 py-2.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent-soft"
      />
    </label>
  );
}
function TextArea({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs font-medium">{label}</span>
      <textarea
        rows={5}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="max-h-52 w-full resize-none overflow-y-auto rounded-lg border border-border-strong px-3 py-2.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent-soft"
      />
    </label>
  );
}
function actionDescription(id: string, metadata: Record<string, string>) {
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
  if (id === "slack")
    return metadata.channel
      ? `Post to ${metadata.channel}`
      : metadata.connectionId
        ? "Configure channel and message"
        : "Choose a Slack account";
  if (id === "google-sheets")
    return metadata.range
      ? `Append to ${metadata.range}`
      : metadata.connectionId
        ? "Configure spreadsheet and row"
        : "Choose a Google account";
  return "Configured action";
}

function buildPayload(
  name: string,
  trigger: AppOption,
  triggerMetadata: Record<string, string>,
  actions: DraftAction[],
) {
  return {
    name: name.trim(),
    availableTriggerId: trigger.id,
    triggerMetadata,
    actions: actions.map((action) => ({
      availableActionId: action.app!.id,
      actionMetadata: action.metadata,
    })),
  };
}

function validateDraft(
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
