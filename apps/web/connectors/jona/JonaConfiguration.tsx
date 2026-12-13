"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, getErrorMessage } from "../../lib/api";
import type { AppConnection } from "../../lib/types";
import type { JonaCatalog } from "../../lib/jona";
import { Select } from "../../components/Select";
import { JonaMark } from "../../components/JonaMark";
import { Icon } from "../../components/Icon";
import { MappingInput } from "../../components/DataMapping";

export function JonaConfiguration({
  metadata,
  onChange,
  section = "all",
}: {
  metadata: Record<string, string>;
  section?: "all" | "setup" | "configure";
  onChange: (value: Record<string, string>) => void;
}) {
  const [catalog, setCatalog] = useState<JonaCatalog>();
  const [connections, setConnections] = useState<AppConnection[]>([]);
  const [error, setError] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [keyProvider, setKeyProvider] = useState("gemini");
  const [keyName, setKeyName] = useState("");
  const [apiKey, setApiKey] = useState("");
  const menu = useRef<HTMLDetailsElement>(null);
  const tier =
    metadata.tier ||
    catalog?.models.find((item) => item.id === metadata.model)?.tier ||
    "standard";
  const selectedTier = catalog?.tiers.find((item) => item.id === tier);
  useEffect(() => {
    let active = true;
    void Promise.all([api.get("/api/v1/jona"), api.get("/api/v1/connections")])
      .then(([response, saved]) => {
        if (!active) return;
        setCatalog(response.data);
        setConnections(
          saved.data.connections.filter(
            (item: AppConnection) =>
              item.connectorKey === "ai" && item.status !== "REVOKED",
          ),
        );
      })
      .catch((caught) => {
        if (active) setError(getErrorMessage(caught));
      });
    return () => {
      active = false;
    };
  }, []);

  function changeTier(next: string) {
    setApiKey("");
    setShowKey(false);
    const rest = { ...metadata };
    delete rest.provider;
    delete rest.model;
    delete rest.connectionId;
    onChange({
      ...rest,
      tier: next,
      model: "auto",
      ...(next === "byok" ? { provider: "gemini" } : {}),
    });
    if (menu.current) menu.current.open = false;
  }
  function chooseConnection(id: string) {
    setApiKey("");
    setShowKey(false);
    const connection = connections.find((item) => item.id === id);
    onChange({
      ...metadata,
      tier: "byok",
      connectionId: id,
      provider: connection?.externalAccountName || "gemini",
      model: "auto",
    });
  }
  async function saveKey() {
    setConnecting(true);
    setError("");
    try {
      const response = await api.post("/api/v1/connections", {
        connectorKey: "ai",
        name: keyName.trim() || `My ${keyProvider} key`,
        credentials: { provider: keyProvider, apiKey },
      });
      const connection = response.data.connection as AppConnection;
      setConnections((previous) => [...previous, connection]);
      onChange({
        ...metadata,
        tier: "byok",
        provider: keyProvider,
        connectionId: connection.id,
        model: "auto",
      });
      setApiKey("");
      setKeyName("");
      setShowKey(false);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setConnecting(false);
    }
  }
  const models =
    catalog?.models.filter((item) =>
      tier === "byok"
        ? item.provider === (metadata.provider || "gemini")
        : item.tier === tier && item.managed,
    ) ?? [];
  return (
    <div className="mt-5 space-y-5">
      <div className="flex items-center gap-3 rounded-xl border border-accent-border bg-accent-soft p-4">
        <JonaMark size={46} />
        <div>
          <h4 className="text-base font-semibold">
            Meet Jona<span className="text-accent">.</span>
          </h4>
          <p className="mt-0.5 text-xs text-secondary">
            AI by FlowForge. A little help for your big ideas.
          </p>
        </div>
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-accent-border p-3 text-xs text-accent"
        >
          {error}
        </p>
      )}
      {section !== "setup" && (
        <>
          <div className="block">
            <span className="mb-2 block text-xs font-medium">
              What should Jona do?
            </span>
            <textarea
              aria-label="What should Jona do?"
              rows={4}
              onDrop={(event) => {
                if (
                  event.dataTransfer.types.includes(
                    "application/x-flowforge-field",
                  )
                )
                  event.preventDefault();
              }}
              maxLength={4000}
              value={metadata.instructions || ""}
              onChange={(event) =>
                onChange({ ...metadata, instructions: event.target.value })
              }
              placeholder="Summarise this payment failure in two sentences. Keep it clear and friendly."
              className="w-full resize-y rounded-lg border border-border-strong bg-surface px-3 py-3 text-sm outline-none focus:border-accent"
            />
            <p className="mt-1 text-xs text-subtle">
              Instructions are fixed. Map previous steps into Input data below.
            </p>
          </div>
          <div className="block">
            <span className="mb-2 block text-xs font-medium">Input data</span>
            <MappingInput
              label="Input data"
              multiline
              maxLength={12000}
              value={metadata.input || ""}
              onChange={(value) => onChange({ ...metadata, input: value })}
              placeholder="Customer: {customer.name}. Reason: {failure.reason}"
              className="w-full resize-y rounded-lg border border-border-strong bg-surface px-3 py-3 text-sm outline-none focus:border-accent"
            />
            <span className="mt-1.5 block text-xs leading-5 text-subtle">
              Use fields from your trigger or previous steps. Only these
              instructions and input are sent to the model.
            </span>
          </div>
        </>
      )}
      {section !== "configure" && (
        <>
          <div className="rounded-xl border border-border bg-surface">
            <details ref={menu} className="relative">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm">
                <span className="font-medium">
                  {selectedTier?.name || "Standard"}{" "}
                  <span className="font-normal text-subtle">
                    ·{" "}
                    {metadata.model && metadata.model !== "auto"
                      ? catalog?.models.find(
                          (item) => item.id === metadata.model,
                        )?.name || metadata.model
                      : "Auto"}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="rounded bg-accent-soft px-2 py-1 text-xs text-accent-ink">
                    {selectedTier?.credits ?? 1} credit
                    {(selectedTier?.credits ?? 1) > 1 ? "s" : ""}
                  </span>
                  <Icon name="chevron" size={14} />
                </span>
              </summary>
              <div className="absolute bottom-full left-0 right-0 z-30 mb-2 max-h-80 overflow-y-auto rounded-xl border border-border-strong bg-surface p-2 shadow-xl">
                <p className="px-3 pb-2 pt-1 text-xs text-subtle">
                  Choose how Jona works
                </p>
                {(catalog?.tiers ?? []).map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    disabled={!item.available}
                    onClick={() => changeTier(item.id)}
                    className={`flex w-full items-start justify-between gap-3 rounded-lg px-3 py-3 text-left disabled:cursor-not-allowed disabled:opacity-50 ${tier === item.id ? "bg-accent-soft text-accent-ink" : "hover:bg-surface-strong"}`}
                  >
                    <span>
                      <span className="block text-sm font-medium">
                        {item.name}
                      </span>
                      <span className="mt-1 block text-xs text-subtle">
                        {item.available
                          ? item.description
                          : "Managed capacity not enabled. Use your own key."}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs">
                      {item.credits} credit{item.credits > 1 ? "s" : ""}
                    </span>
                  </button>
                ))}
              </div>
            </details>
            <div className="border-t border-border px-4 py-3">
              <label className="mb-2 block text-xs text-secondary">Model</label>
              <Select
                label="Jona model"
                value={metadata.model || "auto"}
                onChange={(model) => {
                  const rest = { ...metadata };
                  delete rest.provider;
                  onChange({
                    ...rest,
                    model,
                    ...(tier === "byok"
                      ? { provider: metadata.provider || "gemini" }
                      : {}),
                  });
                }}
                options={[
                  { value: "auto", label: "Auto — Jona picks for you" },
                  ...models.map((item) => ({
                    value: item.id,
                    label: `${item.provider === "gemini" ? "Google" : "OpenAI"} · ${item.name}`,
                  })),
                ]}
                className="w-full"
              />
            </div>
          </div>
          {tier === "byok" ? (
            <div className="space-y-3 rounded-xl border border-border p-4">
              <p className="text-sm font-medium">Connect your AI account</p>
              <p className="text-xs leading-5 text-secondary">
                1 FlowForge credit per successful step. Model usage is billed by
                your provider.
              </p>
              <Select
                label="Your AI key"
                value={metadata.connectionId || ""}
                onChange={chooseConnection}
                options={[
                  { value: "", label: "Choose a saved key" },
                  ...connections.map((item) => ({
                    value: item.id,
                    label: item.name,
                  })),
                ]}
                className="w-full"
              />
              <button
                type="button"
                className="text-xs font-medium text-accent"
                onClick={() => {
                  setShowKey(!showKey);
                  setApiKey("");
                }}
              >
                {" "}
                {showKey ? "Cancel" : "+ Connect a new key"}
              </button>
              {showKey && (
                <div className="space-y-3 border-t border-border pt-3">
                  <Select
                    label="Key provider"
                    value={keyProvider}
                    onChange={setKeyProvider}
                    options={[
                      { value: "gemini", label: "Google Gemini" },
                      { value: "openai", label: "OpenAI" },
                    ]}
                    className="w-full"
                  />
                  <input
                    aria-label="Key connection name"
                    value={keyName}
                    onChange={(event) => setKeyName(event.target.value)}
                    placeholder="Connection name"
                    className="w-full rounded-lg border border-border-strong bg-surface px-3 py-2 text-sm"
                  />
                  <input
                    type="password"
                    autoComplete="new-password"
                    aria-label="API key"
                    value={apiKey}
                    onChange={(event) => setApiKey(event.target.value)}
                    placeholder="Paste your API key"
                    className="w-full rounded-lg border border-border-strong bg-surface px-3 py-2 text-sm"
                  />
                  <p className="text-xs text-subtle">
                    Encrypted at rest. Your key is never stored in workflow
                    definitions.
                  </p>
                  <button
                    type="button"
                    disabled={connecting || apiKey.trim().length < 10}
                    onClick={() => void saveKey()}
                    className="button button-primary disabled:opacity-50"
                  >
                    {connecting ? "Connecting…" : "Save connection"}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs leading-5 text-secondary">
              Powered by FlowForge credits. No API key needed.
            </p>
          )}
        </>
      )}
      <div className="flex items-center justify-between border-t border-border pt-3 text-xs">
        <span className="text-secondary">
          {catalog
            ? `${catalog.balance.toLocaleString()} credits available`
            : "Loading credits…"}
        </span>
        <Link href="/jona" className="font-medium text-accent">
          View usage →
        </Link>
      </div>
      <p className="text-xs leading-5 text-subtle">
        Jona returns text. Use{" "}
        <code className="rounded bg-surface-strong px-1">{"{last.text}"}</code>{" "}
        in the next step. Credits are reserved before execution and refunded if
        the step ultimately fails.
      </p>
    </div>
  );
}
