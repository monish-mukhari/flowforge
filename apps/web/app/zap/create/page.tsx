"use client";

import { Suspense, useEffect, useMemo, useState, type DragEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Icon } from "../../../components/Icon";
import { Select } from "../../../components/Select";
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
                  ([key, value]) => [key, String(value)],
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
    setSavingMode(mode);
    try {
      const payload = buildPayload(name, trigger, triggerMetadata, actions);
      const response = editId
        ? await api.patch(`/api/v1/zap/${editId}`, payload)
        : await api.post("/api/v1/zap", payload);
      const workflowId = editId ?? response.data.zapId;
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
            title={trigger?.name || "Choose a trigger"}
            description={
              trigger
                ? "Starts when your webhook receives data"
                : "Select the event that starts this workflow"
            }
            app={trigger}
            active={selection?.kind === "trigger"}
            complete={!!trigger}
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
                title={action.app?.name || "Choose an action"}
                description={
                  action.app
                    ? actionDescription(action.app.id, action.metadata)
                    : "Select what should happen next"
                }
                app={action.app}
                active={
                  selection?.kind === "action" && selection.index === index
                }
                complete={!!action.app}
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
                  ? trigger?.name || "Choose an app"
                  : selectedAction?.app?.name || "Choose an app"}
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
          <div className="p-6">
            {loading && (
              <div className="h-36 animate-pulse rounded-lg bg-surface-strong" />
            )}
            {!loading && selection.kind === "trigger" && (
              <Chooser
                items={triggers}
                selectedId={trigger?.id}
                onSelect={(app) => {
                  setTrigger(app);
                  setTriggerMetadata(
                    app.id === "schedule"
                      ? { intervalSeconds: "60" }
                      : app.id === "polling"
                        ? { intervalSeconds: "60", method: "GET" }
                        : {},
                  );
                  setDirty(true);
                }}
                title="Trigger event"
              />
            )}
            {!loading &&
              selection.kind === "trigger" &&
              trigger &&
              (trigger.id === "schedule" || trigger.id === "polling") && (
                <div className="mt-5 space-y-3">
                  <label className="block text-sm font-medium">
                    Interval (seconds)
                    <input
                      className="mt-1 w-full rounded-lg border p-2"
                      value={triggerMetadata.intervalSeconds ?? "60"}
                      onChange={(e) => {
                        setTriggerMetadata({
                          ...triggerMetadata,
                          intervalSeconds: e.target.value,
                        });
                        setDirty(true);
                      }}
                    />
                  </label>
                  {trigger.id === "polling" && (
                    <label className="block text-sm font-medium">
                      HTTPS URL
                      <input
                        className="mt-1 w-full rounded-lg border p-2"
                        value={triggerMetadata.url ?? ""}
                        onChange={(e) => {
                          setTriggerMetadata({
                            ...triggerMetadata,
                            url: e.target.value,
                          });
                          setDirty(true);
                        }}
                        placeholder="https://api.example.com/feed"
                      />
                    </label>
                  )}
                </div>
              )}
            {!loading &&
              selection.kind === "action" &&
              !selectedAction?.app && (
                <Chooser
                  items={availableActions}
                  onSelect={(app) =>
                    updateAction(selection.index, {
                      app,
                      metadata: app.id === "http" ? { method: "POST" } : {},
                    })
                  }
                  title="Available actions"
                />
              )}
            {!loading && selection.kind === "action" && selectedAction?.app && (
              <ActionConfiguration
                action={selectedAction}
                connections={connections}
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

function StepCard({
  number,
  label,
  title,
  description,
  app,
  active,
  complete,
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
        className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-medium ${complete ? "bg-success-soft text-success" : "bg-accent-soft text-accent-ink"}`}
      >
        {complete ? "✓" : "!"}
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
  connections,
  onChange,
  onChangeApp,
  solanaWallet,
  walletBusy,
  onCreateWallet,
}: {
  action: DraftAction;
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
      <div className="mb-6 flex items-center gap-3 rounded-lg bg-background p-3">
        <AppIcon app={action.app} />
        <div className="font-medium">{action.app?.name}</div>
        <button
          onClick={onChangeApp}
          className="ml-auto text-xs font-medium text-accent-ink hover:underline"
        >
          Change
        </button>
      </div>
      <div className="rounded-lg border border-border p-4">
        <h3 className="font-medium">Configure action</h3>
        <p className="mt-1 text-xs leading-5 text-subtle">
          Use values like{" "}
          <code className="rounded bg-surface-strong px-1">
            {"{customer.email}"}
          </code>{" "}
          to insert data from the webhook payload.
        </p>
        {action.app?.id === "email" && (
          <div className="mt-5 space-y-4">
            <ConnectionSelect
              connectorKey="email"
              connections={connections}
              value={metadata.connectionId || ""}
              optional
              onChange={(value) =>
                onChange({ ...metadata, connectionId: value })
              }
            />
            <Field
              label="To"
              value={metadata.email || ""}
              placeholder="{customer.email}"
              onChange={(value) => onChange({ ...metadata, email: value })}
            />
            <TextArea
              label="Message"
              value={metadata.body || ""}
              placeholder="Hi {customer.name}, your payment was received."
              onChange={(value) => onChange({ ...metadata, body: value })}
            />
          </div>
        )}
        {action.app?.id === "solana" && (
          <div className="mt-5 space-y-4">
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
            <Field
              label="Wallet address"
              value={metadata.address || ""}
              placeholder="{wallet.address}"
              onChange={(value) => onChange({ ...metadata, address: value })}
            />
            <Field
              label="Amount in SOL"
              value={metadata.amount || ""}
              placeholder="{payment.amount}"
              onChange={(value) => onChange({ ...metadata, amount: value })}
            />
          </div>
        )}
        {action.app?.id === "http" && (
          <div className="mt-5 space-y-4">
            <ConnectionSelect
              connectorKey="http"
              connections={connections}
              value={metadata.connectionId || ""}
              optional
              onChange={(value) =>
                onChange({ ...metadata, connectionId: value })
              }
            />
            <SelectField
              label="Method"
              value={metadata.method || "POST"}
              options={["GET", "POST", "PUT", "PATCH", "DELETE"]}
              onChange={(value) => onChange({ ...metadata, method: value })}
            />
            <Field
              label="HTTPS URL"
              value={metadata.url || ""}
              placeholder="https://api.example.com/items"
              onChange={(value) => onChange({ ...metadata, url: value })}
            />
            <TextArea
              label="Headers (JSON)"
              value={metadata.headers || ""}
              placeholder={'{"content-type":"application/json"}'}
              onChange={(value) => onChange({ ...metadata, headers: value })}
            />
            <TextArea
              label="Body"
              value={metadata.body || ""}
              placeholder={'{"name":"{customer.name}"}'}
              onChange={(value) => onChange({ ...metadata, body: value })}
            />
          </div>
        )}
        {action.app?.id === "slack" && (
          <div className="mt-5 space-y-4">
            <ConnectionSelect
              connectorKey="slack"
              connections={connections}
              value={metadata.connectionId || ""}
              onChange={(value) =>
                onChange({ ...metadata, connectionId: value })
              }
            />
            <Field
              label="Channel ID"
              value={metadata.channel || ""}
              placeholder="C0123456789"
              onChange={(value) => onChange({ ...metadata, channel: value })}
            />
            <TextArea
              label="Message"
              value={metadata.text || ""}
              placeholder="New order from {customer.name}"
              onChange={(value) => onChange({ ...metadata, text: value })}
            />
          </div>
        )}
        {action.app?.id === "google-sheets" && (
          <div className="mt-5 space-y-4">
            <ConnectionSelect
              connectorKey="google-sheets"
              connections={connections}
              value={metadata.connectionId || ""}
              onChange={(value) =>
                onChange({ ...metadata, connectionId: value })
              }
            />
            <Field
              label="Spreadsheet ID"
              value={metadata.spreadsheetId || ""}
              placeholder="1AbC..."
              onChange={(value) =>
                onChange({ ...metadata, spreadsheetId: value })
              }
            />
            <Field
              label="Range"
              value={metadata.range || ""}
              placeholder="Sheet1!A:Z"
              onChange={(value) => onChange({ ...metadata, range: value })}
            />
            <TextArea
              label="Row values (JSON array)"
              value={metadata.values || ""}
              placeholder={'["{customer.name}", "{customer.email}"]'}
              onChange={(value) => onChange({ ...metadata, values: value })}
            />
          </div>
        )}
      </div>
      <div className="draft-notice" role="status">
        <span className="draft-notice-icon">
          <Icon name="check" size={16} />
        </span>
        <div>
          <strong className="block text-sm font-medium">
            Ready in your draft
          </strong>
          <p className="mt-1 text-xs leading-5 text-secondary">
            These settings will be included when you save or publish.
          </p>
        </div>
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
      : "Choose a Slack connection";
  if (id === "google-sheets")
    return metadata.range
      ? `Append to ${metadata.range}`
      : "Choose a Google connection";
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

function validateAction(action: DraftAction) {
  if (!action.app) return ["Choose an app for every action."];
  if (action.app.id === "email") {
    const errors: string[] = [];
    const recipient = action.metadata.email?.trim() ?? "";
    if (!recipient) errors.push("Email actions require a recipient.");
    else if (
      !recipient.includes("{") &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)
    )
      errors.push("Enter a valid email recipient or payload template.");
    if (!action.metadata.body?.trim())
      errors.push("Email actions require a message.");
    return errors;
  }
  if (action.app.id === "solana") {
    const errors: string[] = [];
    const address = action.metadata.address?.trim() ?? "";
    const amount = action.metadata.amount?.trim() ?? "";
    if (!address) errors.push("Solana actions require a wallet address.");
    if (!amount) errors.push("Solana actions require an amount.");
    else if (!amount.includes("{") && !(Number(amount) > 0))
      errors.push("Solana amount must be positive or use a payload template.");
    return errors;
  }
  if (action.app.id === "http") {
    const errors: string[] = [];
    if (!action.metadata.url?.trim())
      errors.push("HTTP actions require a URL.");
    else if (
      !action.metadata.url.includes("{") &&
      !action.metadata.url.startsWith("https://")
    )
      errors.push("HTTP actions require an HTTPS URL.");
    if (!action.metadata.method) errors.push("HTTP actions require a method.");
    for (const field of ["headers", "body"] as const) {
      const value = action.metadata[field]?.trim();
      if (field === "headers" && value && !value.includes("{")) {
        try {
          JSON.parse(value);
        } catch {
          errors.push("HTTP headers must be valid JSON.");
        }
      }
    }
    return errors;
  }
  if (action.app.id === "slack") {
    const errors: string[] = [];
    if (!action.metadata.connectionId)
      errors.push("Slack actions require a connection.");
    if (!action.metadata.channel?.trim())
      errors.push("Slack actions require a channel ID.");
    if (!action.metadata.text?.trim())
      errors.push("Slack actions require a message.");
    return errors;
  }
  if (action.app.id === "google-sheets") {
    const errors: string[] = [];
    if (!action.metadata.connectionId)
      errors.push("Google Sheets actions require a connection.");
    if (!action.metadata.spreadsheetId?.trim())
      errors.push("Google Sheets actions require a spreadsheet ID.");
    if (!action.metadata.range?.trim())
      errors.push("Google Sheets actions require a range.");
    if (!action.metadata.values?.trim())
      errors.push("Google Sheets actions require row values.");
    return errors;
  }
  return [];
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
  if (trigger?.id === "polling" && !triggerMetadata.url?.startsWith("https://"))
    errors.push("Polling triggers require an HTTPS URL.");
  if (!actions.length) errors.push("Add at least one action.");
  actions.forEach((action) => errors.push(...validateAction(action)));
  return [...new Set(errors)];
}
