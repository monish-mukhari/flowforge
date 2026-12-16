"use client";
import { Icon } from "../../../components/Icon";
import type { NodeCommand } from "./NodeToolbar";
import { WorkflowCanvas, layout } from "./WorkflowCanvas";
import { StepOptions } from "./StepOptions";
import { actionHistory } from "./action-history";
import { Suspense, useReducer, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { validateAction } from "../../../lib/builder-validation";
import { StepWizard } from "../../../components/StepWizard";
import {
  flowPaths,
  ACTION_CATALOG,
  actionEvent,
} from "@repo/connectors/catalog";
import { ActionStepTest } from "../../../components/ActionStepTest";
import {
  actionSetupErrors,
  invalidateActionReviews,
  signature,
  type WizardRecord,
} from "../../../lib/step-wizard";
import { Brand } from "../../../components/Brand";
import { api, getErrorMessage } from "../../../lib/api";
import type { AppConnection, AppOption } from "../../../lib/types";
import {
  insertItem,
  remapSteps,
  reorderItem,
} from "../../../lib/workflow-order";
import {
  DataMappingProvider,
  PreviousStepData,
} from "../../../components/DataMapping";
import {
  type DraftAction,
  actionDescription,
  validateDraft,
  buildPayload,
} from "./draft";
import { ActionConfiguration } from "./ActionConfiguration";
import { StepCard, InsertLine } from "./StepCard";
import { Chooser } from "./Chooser";
import { loadEditor } from "./editor-data";
import { useDraftAutosave } from "./useDraftAutosave";
import { actionReviews } from "./reviews";
import { triggerModel } from "./trigger-model";
import { TriggerStep } from "./TriggerStep";

type Selection = { kind: "trigger" } | { kind: "action"; index: number };

function CreateZapContent() {
  const [wizardRecords, setWizardRecords] = useState<
    Record<string, WizardRecord>
  >({});
  const [freeform, setFreeform] = useState(false);
  const [pins, setPins] = useState<Record<number, unknown>>({});
  const [clipboardNotice, setClipboardNotice] = useState("");
  const [sampleText, setSampleText] = useState("{}");
  const [testDraftId, setTestDraftId] = useState<string>();
  const [name, setName] = useState("Untitled workflow");
  const [triggers, setTriggers] = useState<AppOption[]>([]);
  const [availableActions, setAvailableActions] = useState<AppOption[]>([]);
  const [connections, setConnections] = useState<AppConnection[]>([]);
  const [trigger, setTrigger] = useState<AppOption>();
  const [triggerMetadata, setTriggerMetadata] = useState<
    Record<string, string>
  >({});
  const [history, dispatchActions] = useReducer(actionHistory, {
    past: [],
    present: [{ key: 1, metadata: {} }],
    future: [],
  });
  const actions = history.present;
  function restoreActions(type: "undo" | "redo") {
    dispatchActions({ type });
    setWizardRecords((current) => ({ trigger: current.trigger ?? {} }));
    setSelection(null);
    setDirty(true);
    setError("");
  }
  const [selection, setSelection] = useState<Selection | null>({
    kind: "trigger",
  });
  const panelOpen = selection !== null;
  useEffect(() => {
    if (!panelOpen) return;
    const bodyOverflow = document.body.style.overflow;
    const rootOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = bodyOverflow;
      document.documentElement.style.overflow = rootOverflow;
    };
  }, [panelOpen]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingMode, setSavingMode] = useState<"draft" | "publish" | null>(
    null,
  );
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get("edit");
  const [dirty, setDirty] = useState(false);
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
    setTestDraftId(undefined);
    setPins({});
    setWizardRecords({});
    if (!editId) {
      setName("Untitled workflow");
      setTrigger(undefined);
      setTriggerMetadata({});
      dispatchActions({
        type: "reset",
        actions: [{ key: Date.now(), metadata: {} }],
      });
      setSelection({ kind: "trigger" });
      setDirty(false);

      window.localStorage.removeItem("flowforge:new-workflow-draft");
    }

    loadEditor(
      editId,
      searchParams.get("template"),
      searchParams.get("restore"),
    )
      .then(({ triggers, availableActions, wallet, connections, initial }) => {
        if (!active) return;
        setTriggers(triggers);
        setAvailableActions(availableActions);
        setSolanaWallet(wallet);
        setConnections(connections);
        if (initial) {
          setName(initial.name);
          setTrigger(initial.trigger);
          setTriggerMetadata(initial.triggerMetadata);
          dispatchActions({ type: "reset", actions: initial.actions });
          setDirty(initial.dirty);
        }
      })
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

  const autosaveState = useDraftAutosave({
    dirty,
    loading: loading || Boolean(savingMode),
    editId,
    actions,
    name,
    trigger,
    triggerMetadata,
    valid: validationErrors.length === 0,
    setDirty,
  });
  function updateAction(index: number, next: Partial<DraftAction>) {
    if ("app" in next) {
      next.editor = { ...actions[index]?.editor, disabled: false };
      setPins((current) => ({ ...current, [actions[index]!.key]: undefined }));
      const key = actions[index]?.key;
      if (key !== undefined)
        setWizardRecords((previous) => ({
          ...previous,
          [`action:${key}`]: {},
        }));
    }
    setDirty(true);
    dispatchActions({ type: "patch", index, patch: next });
  }

  function changeOrder(next: DraftAction[], index: number | null) {
    const updated = remapSteps(actions, next);
    if (!updated) {
      setError(
        "This change would break a mapping. Remove the reference or keep its source before the step that uses it.",
      );
      return;
    }
    setError("");
    dispatchActions({ type: "edit", actions: updated });
    setSelection(index === null ? null : { kind: "action", index });
    setDirty(true);
  }

  function nextCanvasPosition() {
    const previous = actions.at(-1);
    const point = { ...layout(actions.length), ...previous?.editor };
    return point.x + 300 <= 5000
      ? { x: point.x + 300, y: point.y }
      : { x: 40, y: Math.min(5000, point.y + 180) };
  }
  function insertAction(index: number) {
    if (loading || savingMode || actions.length >= 25) return;
    changeOrder(
      insertItem<DraftAction>(actions, index, {
        key: Math.max(Date.now(), ...actions.map((action) => action.key + 1)),
        metadata: {},
        ...(freeform && index === actions.length
          ? { editor: nextCanvasPosition() }
          : {}),
      }),
      index,
    );
  }

  function moveDraftAction(from: number, to: number) {
    if (from === to || to < 0 || to >= actions.length) return;
    changeOrder(reorderItem(actions, from, to), to);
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
      try {
        flowPaths(
          actions.map((a) => ({
            actionType: a.app?.id ?? "",
            input: a.metadata,
          })),
        );
      } catch (e) {
        setError(e instanceof Error ? e.message : "Check workflow paths.");
        return;
      }
      const unreviewed = actions.findIndex(
        (action, index) =>
          !action.editor?.disabled &&
          (wizardRecords[`action:${action.key}`]?.reviewed !==
            configureSignature(index) ||
            !wizardRecords[`action:${action.key}`]?.outcome),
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

  useEffect(() => {
    if (!clipboardNotice) return;
    const timer = window.setTimeout(() => setClipboardNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [clipboardNotice]);

  async function copyAction(index?: number) {
    const action = typeof index === "number" ? actions[index] : selectedAction;
    if (!action?.app) return;
    const metadata = { ...action.metadata };
    delete metadata.connectionId;
    try {
      await navigator.clipboard.writeText(
        JSON.stringify({
          format: "flowforge-action-v1",
          app: action.app.id,
          disabled: !!action.editor?.disabled,
          metadata,
        }),
      );
      setClipboardNotice("Action copied. Check mappings after pasting.");
    } catch {
      setClipboardNotice("Clipboard access unavailable.");
    }
  }
  function nodeCommand(index: number, command: NodeCommand) {
    if (loading || savingMode) return;
    const selected =
      index < 0
        ? { kind: "trigger" as const }
        : { kind: "action" as const, index };
    if (command === "edit" || command === "test") {
      setSelection(selected);
      if (command === "test") {
        const id = index < 0 ? "trigger" : "action:" + actions[index]!.key;
        setWizardRecords((previous) => ({
          ...previous,
          [id]: { ...previous[id], stage: "test" },
        }));
      }
      return;
    }
    const action = actions[index];
    if (!action) return;
    if (command === "copy") {
      void copyAction(index);
      return;
    }
    if (command === "toggle" && action.app?.id !== "flow-control") {
      updateAction(index, {
        editor: { ...action.editor, disabled: !action.editor?.disabled },
      });
      return;
    }
    if (command === "delete") {
      changeOrder(
        actions.filter((_, i) => i !== index),
        null,
      );
      return;
    }
    if (command === "duplicate" && actions.length < 25) {
      const point = { ...layout(index + 1), ...action.editor };
      changeOrder(
        insertItem(actions, index + 1, {
          ...action,
          key: Math.max(Date.now(), ...actions.map((a) => a.key + 1)),
          metadata: { ...action.metadata },
          editor: {
            ...action.editor,
            x: Math.min(5000, point.x + 32),
            y: Math.min(5000, point.y + 140),
          },
        }),
        index + 1,
      );
    }
  }
  async function pasteAction() {
    if (loading || savingMode || actions.length >= 25) return;
    try {
      const raw = await navigator.clipboard.readText();
      if (raw.length > 128000) throw new Error();
      const item = JSON.parse(raw);
      const app = availableActions.find((a) => a.id === item.app);
      if (
        item.format !== "flowforge-action-v1" ||
        !app ||
        !item.metadata ||
        Array.isArray(item.metadata) ||
        typeof item.metadata !== "object" ||
        !Object.values(item.metadata).every((v) => typeof v === "string")
      )
        throw new Error();
      delete item.metadata.connectionId;
      changeOrder(
        [
          ...actions,
          {
            key: Math.max(Date.now(), ...actions.map((a) => a.key + 1)),
            metadata: item.metadata,
            editor: {
              ...(freeform ? nextCanvasPosition() : {}),
              disabled: app.id !== "flow-control" && item.disabled === true,
            },
            app,
          },
        ],
        actions.length,
      );
      setClipboardNotice("Review the pasted fields and select a connection.");
    } catch {
      setClipboardNotice("Copy a FlowForge action and allow clipboard access.");
    }
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        loading ||
        savingMode ||
        e.defaultPrevented ||
        (e.target instanceof HTMLElement &&
          e.target.closest(
            'input,textarea,select,[contenteditable],dialog,[role="combobox"],[role="listbox"]',
          ))
      )
        return;
      if (e.key === "Escape") setSelection(null);
      if (
        e.shiftKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.toLowerCase() === "a"
      ) {
        e.preventDefault();
        insertAction(actions.length);
        return;
      }
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key.toLowerCase() === "z") {
        e.preventDefault();
        restoreActions(e.shiftKey ? "redo" : "undo");
      }
      if (
        e.key.toLowerCase() === "c" &&
        selectedAction?.app &&
        !window.getSelection()?.toString()
      ) {
        e.preventDefault();
        void copyAction();
      }
      if (e.key.toLowerCase() === "v") {
        e.preventDefault();
        void pasteAction();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });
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

  const model = triggerModel(trigger, triggerMetadata);
  const {
    selectedTriggerEvent,
    sheetsApp,
    gmailApp,
    accountTrigger,
    triggerTitle,
    triggerConfigureSignature,
  } = model;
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

  const {
    setupSignature,
    configureSignature,
    previousOutputs,
    mappingSources,
  } = actionReviews({
    pins,
    actions,
    trigger,
    triggerMetadata,
    sampleText,
    triggerComplete,
    wizardRecords,
    solanaWallet,
  });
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
    if (action.editor?.disabled)
      throw new Error("Enable this action to test it.");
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
    <main
      className={`${freeform ? "h-dvh overflow-hidden" : "min-h-screen"} bg-background [font-family:var(--font-geist-sans)]`}
    >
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
        className={`${freeform ? "h-dvh bg-background pt-14" : "grid-canvas min-h-screen px-4 pb-16 pt-24"} transition-[padding-right] ${selection ? "lg:pr-[430px]" : ""}`}
      >
        <div
          className={
            freeform ? "h-full w-full min-w-0" : "mx-auto w-full max-w-xl"
          }
        >
          {clipboardNotice && (
            <div
              role="status"
              className="fixed bottom-5 left-1/2 z-50 flex max-w-[90vw] -translate-x-1/2 items-center gap-3 rounded border border-border bg-surface px-4 py-3 text-sm shadow-sm"
            >
              {clipboardNotice}
              <button
                type="button"
                aria-label="Dismiss clipboard message"
                onClick={() => setClipboardNotice("")}
              >
                <Icon name="close" size={14} />
              </button>
            </div>
          )}
          {freeform ? (
            <>
              <WorkflowCanvas
                actions={actions}
                trigger={trigger}
                add={() => insertAction(actions.length)}
                activeIndex={
                  selection?.kind === "trigger"
                    ? -1
                    : selection?.kind === "action"
                      ? selection.index
                      : undefined
                }
                command={nodeCommand}
                toggleLayout={() => setFreeform(false)}
                disabled={loading || !!savingMode}
                select={(index) =>
                  setSelection(
                    index < 0 ? { kind: "trigger" } : { kind: "action", index },
                  )
                }
                move={(index, point) =>
                  updateAction(index, {
                    editor: { ...actions[index]!.editor, ...point },
                  })
                }
                arrange={() =>
                  changeOrder(
                    actions.map((a, i) => ({
                      ...a,
                      editor: { ...a.editor, ...layout(i + 1) },
                    })),
                    null,
                  )
                }
              />
            </>
          ) : (
            <>
              <button
                type="button"
                title="Freeform canvas"
                aria-label="Freeform canvas"
                className="fixed bottom-4 left-4 z-20 button button-secondary"
                onClick={() => setFreeform(true)}
              >
                <Icon name="workflow" />
              </button>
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
                    if (draggedIndex !== null)
                      moveDraftAction(draggedIndex, index);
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
                    label={action.editor?.disabled ? "Disabled" : "Action"}
                    title={
                      action.editor?.label ||
                      (action.app
                        ? actionEvent(action.app.id, action.metadata)?.label ||
                          (ACTION_CATALOG[action.app.id]
                            ? "Select the event"
                            : action.app.name)
                        : "Choose an action")
                    }
                    description={
                      action.editor?.note ||
                      (action.app
                        ? actionDescription(action.app.id, action.metadata)
                        : "Select what should happen next")
                    }
                    app={action.app}
                    active={
                      selection?.kind === "action" && selection.index === index
                    }
                    reviewStatus={
                      wizardRecords[`action:${action.key}`]?.reviewed ===
                      configureSignature(index)
                        ? wizardRecords[`action:${action.key}`]?.outcome
                        : undefined
                    }
                    complete={
                      wizardRecords[`action:${action.key}`]?.reviewed ===
                        configureSignature(index) &&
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
                            changeOrder(
                              actions.filter((_, i) => i !== index),
                              null,
                            );
                          }
                        : undefined
                    }
                  />
                  <InsertLine onInsert={() => insertAction(index + 1)} />
                </div>
              ))}
            </>
          )}
          {error && (
            <div
              role="alert"
              className={`${freeform ? "fixed bottom-20 left-1/2 z-40 w-80 max-w-[90vw] -translate-x-1/2" : "mx-auto mt-8 max-w-md"} rounded-lg border border-danger-border bg-danger-soft p-4 text-center text-sm font-medium text-danger`}
            >
              {error}
            </div>
          )}
        </div>
      </section>

      {selection && (
        <aside className="fixed bottom-0 right-0 top-14 z-30 flex w-full flex-col overflow-hidden border-l border-border-strong bg-surface shadow-2xl sm:w-[420px]">
          <div className="flex shrink-0 items-center justify-between border-b border-border px-6 py-5">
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
          <div
            className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain"
            data-step-panel-scroll
          >
            {selection.kind === "action" && selectedAction?.app && (
              <StepOptions
                key={selectedAction.key}
                action={selectedAction}
                patch={(editor) => updateAction(selection.index, { editor })}
                pinned={pins[selectedAction.key] !== undefined}
                pin={(output) =>
                  setPins((current) => ({
                    ...current,
                    [selectedAction.key]: output,
                  }))
                }
                output={
                  previousOutputs(selection.index + 1)[String(selection.index)]
                }
                copy={() => void copyAction()}
              />
            )}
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
              <TriggerStep
                model={model}
                trigger={trigger}
                triggerMetadata={triggerMetadata}
                connections={connections}
                setConnections={setConnections}
                onReset={() => {
                  setTrigger(undefined);
                  setTriggerMetadata({});
                  setSampleText("{}");
                  setWizardRecords((previous) => ({
                    ...previous,
                    trigger: {},
                  }));
                  setDirty(true);
                }}
                onMetadata={(metadata) => {
                  setTriggerMetadata(metadata);
                  setDirty(true);
                }}
                changeTriggerEvent={changeTriggerEvent}
                record={wizardRecords.trigger || {}}
                onReview={(record) =>
                  setWizardRecords((previous) => ({
                    ...previous,
                    trigger: record,
                  }))
                }
                sampleText={sampleText}
                setSampleText={setSampleText}
                workflowId={editId || testDraftId}
                name={name}
                setTestDraftId={setTestDraftId}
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
                needsConfigure={
                  actionEvent(selectedAction.app.id, selectedAction.metadata)
                    ?.fields.length !== 0
                }
                onChange={(record) =>
                  setWizardRecords((previous) => ({
                    ...previous,
                    [`action:${selectedAction.key}`]: record,
                  }))
                }
                setupSignature={setupSignature(selectedAction)}
                configureSignature={configureSignature(selection.index)}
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
                  <DataMappingProvider
                    key={selectedAction.key}
                    sources={mappingSources(selection.index)}
                  >
                    <PreviousStepData
                      sources={mappingSources(selection.index)}
                      acceptsList={actionEvent(
                        selectedAction.app.id,
                        selectedAction.metadata,
                      )?.fields.some((field) => field.acceptsList)}
                    />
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
                  </DataMappingProvider>
                }
                test={(complete) => (
                  <ActionStepTest
                    key={configureSignature(selection.index)}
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
          </div>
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
