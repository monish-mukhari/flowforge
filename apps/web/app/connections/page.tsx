"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { TokenConnection } from "../../components/TokenConnection";
import type { OAuthProvider } from "@repo/connectors/credentials";
import { connectorDefinition } from "@repo/connectors/catalog";
import type { TokenApp } from "@repo/connectors/token-connections";
import { Select } from "../../components/Select";
import { PageHeader } from "../../components/PageHeader";
import { DashboardShell } from "../../components/DashboardShell";
import { AppIcon } from "../../components/AppIcon";
import { api, getErrorMessage } from "../../lib/api";
import type { AppConnection, AppOption } from "../../lib/types";

function ConnectionsPageContent() {
  const searchParams = useSearchParams();
  const [connections, setConnections] = useState<AppConnection[]>([]);
  const [search, setSearch] = useState("");
  const [catalog, setCatalog] = useState<AppOption[]>([]);
  const [mode, setMode] = useState<"email" | "http" | TokenApp | null>(null);
  const [oauthMode, setOauthMode] = useState<OAuthProvider | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [organizations, setOrganizations] = useState<
    Array<{ id: string; name: string; role: string }>
  >([]);
  const [shareTarget, setShareTarget] = useState<Record<string, string>>({});

  async function load() {
    const [saved, definitions, workspaceResponse] = await Promise.all([
      api.get("/api/v1/connections"),
      api.get("/api/v1/connections/catalog"),
      api.get("/api/v1/organizations"),
    ]);
    setConnections(saved.data.connections);
    setCatalog(definitions.data.connectors);
    setOrganizations(workspaceResponse.data.organizations);
  }

  useEffect(() => {
    void load().catch((caught) => setError(getErrorMessage(caught)));
  }, []);

  async function connectOAuth(
    provider: OAuthProvider,
    credentials?: { clientId: string; clientSecret: string; botToken?: string },
  ) {
    setBusy(provider);
    setError("");
    try {
      const response = await api.post(
        `/api/v1/connections/oauth/${provider}/start`,
        credentials ?? {},
      );
      window.location.assign(response.data.authorizationUrl);
    } catch (caught) {
      setError(getErrorMessage(caught));
      setBusy("");
    }
  }

  function chooseManual(id: string) {
    setForm({});
    setMode(id as "email" | "http" | TokenApp);
  }
  async function createManual() {
    if (mode !== "http" && mode !== "email") return;
    setBusy("create");
    setError("");
    try {
      const credentials =
        mode === "email"
          ? {
              host: form.host,
              port: Number(form.port || 587),
              secure: form.secure === "true",
              username: form.username || undefined,
              password: form.password || undefined,
              from: form.from,
            }
          : {
              authType: form.authType || "NONE",
              token: form.token || undefined,
              headerName: form.headerName || undefined,
              apiKey: form.apiKey || undefined,
              username: form.username || undefined,
              password: form.password || undefined,
            };
      await api.post("/api/v1/connections", {
        connectorKey: mode,
        name: form.name,
        credentials,
      });
      setMode(null);
      setForm({});
      await load();
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusy("");
    }
  }

  async function test(id: string) {
    setBusy(id);
    setError("");
    try {
      await api.post(`/api/v1/connections/${id}/test`);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      await load();
      setBusy("");
    }
  }

  async function remove(id: string) {
    if (
      !window.confirm(
        "Remove this connection? Workflows using it will need another connection.",
      )
    )
      return;
    setBusy(id);
    try {
      await api.delete(`/api/v1/connections/${id}`);
      await load();
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusy("");
    }
  }

  async function share(id: string) {
    const organizationId = shareTarget[id];
    if (!organizationId) return;
    setBusy(id);
    try {
      await api.post(`/api/v1/connections/${id}/share`, { organizationId });
      await load();
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusy("");
    }
  }

  const oauthResult = searchParams.get("connected");
  const oauthError = searchParams.get("error");
  return (
    <DashboardShell>
      <main className="workspace-page">
        <PageHeader title="Connections" />
        {oauthResult && (
          <Notice tone="success">{oauthResult} connected successfully.</Notice>
        )}
        {(error || oauthError) && (
          <Notice tone="error">
            {error || `Connection failed: ${oauthError}`}
          </Notice>
        )}

        <input
          type="search"
          aria-label="Search apps"
          placeholder="Search apps"
          className="mt-6 w-full rounded border border-border-strong bg-surface px-3 py-2 text-sm sm:max-w-sm"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <section className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {catalog
            .filter((item) =>
              item.name.toLowerCase().includes(search.trim().toLowerCase()),
            )
            .filter(
              (item) =>
                item.authType === "TOKEN" ||
                Boolean(item.oauthProvider) ||
                ["email", "http", "slack", "google-sheets", "gmail"].includes(
                  item.id,
                ),
            )
            .map((connector) => (
              <div
                key={connector.id}
                className="card p-5 transition card-interactive"
              >
                <AppIcon app={connector} size="lg" />
                <h2 className="mt-3 font-medium">
                  {connector.name}{" "}
                  <span className="text-xs text-subtle">
                    v{connector.version}
                  </span>
                </h2>
                <p className="mt-1 min-h-10 text-xs text-secondary">
                  {connector.description}
                </p>
                {connector.setupIssue ? (
                  <p className="mt-4 text-sm text-secondary">
                    {connector.setupIssue}
                  </p>
                ) : (
                  <button
                    type="button"
                    disabled={busy === connector.id}
                    onClick={() =>
                      connector.oauthProvider
                        ? connector.oauthConfigured
                          ? void connectOAuth(connector.id as OAuthProvider)
                          : setOauthMode(connector.id as OAuthProvider)
                        : chooseManual(connector.id)
                    }
                    className="button button-primary mt-4 w-full disabled:opacity-50"
                  >
                    {connector.oauthProvider
                      ? connector.oauthConfigured
                        ? `Connect ${connector.name}`
                        : `Set up ${connector.name}`
                      : connector.authType === "TOKEN"
                        ? `Connect ${connector.name}`
                        : `Add ${connector.name}`}
                  </button>
                )}
                {connector.oauthProvider &&
                  connector.oauthProvider !== "openrouter" &&
                  connector.oauthProvider !== "woocommerce" &&
                  connector.oauthConfigured && (
                    <button
                      type="button"
                      onClick={() =>
                        setOauthMode(connector.id as OAuthProvider)
                      }
                      className="mt-2 w-full text-xs font-medium text-accent-ink hover:underline"
                    >
                      Use my own OAuth app
                    </button>
                  )}
              </div>
            ))}
        </section>

        {mode && mode !== "email" && mode !== "http" && (
          <TokenConnection
            key={mode}
            app={mode}
            onClose={() => setMode(null)}
            onSave={() => {
              setMode(null);
              void load();
            }}
          />
        )}
        {(mode === "email" || mode === "http") && (
          <ManualConnection
            mode={mode}
            form={form}
            setForm={setForm}
            close={() => setMode(null)}
            save={createManual}
            busy={busy === "create"}
          />
        )}

        {oauthMode && (
          <OAuthConnection
            key={oauthMode}
            provider={oauthMode}
            busy={busy === oauthMode}
            close={() => setOauthMode(null)}
            connect={(credentials) => void connectOAuth(oauthMode, credentials)}
          />
        )}

        <section className="mt-8">
          <h2 className="text-xl font-medium">Saved connections</h2>
          {connections.length === 0 ? (
            <div className="mt-3 rounded-lg border border-dashed border-border-strong p-10 text-center text-sm text-secondary">
              No connections yet.
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              {connections.map((connection) => (
                <article
                  key={connection.id}
                  className="card flex flex-wrap items-center gap-4 p-5"
                >
                  <AppIcon
                    app={{
                      id: connection.connectorKey,
                      name: connection.connectorKey,
                    }}
                  />
                  <div>
                    <strong>{connection.name}</strong>
                    <p className="text-xs text-secondary">
                      {connection.connectorKey} ·{" "}
                      {connection.externalAccountName || "manual credentials"}
                    </p>
                    {connection.lastError && (
                      <p className="text-xs text-danger">
                        {connection.lastError}
                      </p>
                    )}
                  </div>
                  <span
                    className={`ml-auto rounded-full px-2 py-1 text-xs font-medium ${connection.status === "ACTIVE" ? "bg-success-soft text-success" : "bg-danger-soft text-danger"}`}
                  >
                    {connection.status}
                  </span>
                  {!connection.owned && (
                    <span className="rounded-full bg-accent-soft px-2 py-1 text-xs font-medium text-accent-ink">
                      Shared by {connection.organization?.name ?? "workspace"}
                    </span>
                  )}
                  {connection.owned &&
                    organizations.some(
                      (organization) =>
                        organization.role === "OWNER" ||
                        organization.role === "ADMIN",
                    ) && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Select
                          label={`Share ${connection.name} with workspace`}
                          value={
                            shareTarget[connection.id] ??
                            connection.organizationId ??
                            ""
                          }
                          onChange={(value) =>
                            setShareTarget((current) => ({
                              ...current,
                              [connection.id]: value,
                            }))
                          }
                          className="w-44"
                          options={[
                            { value: "", label: "Choose workspace" },
                            ...organizations
                              .filter(
                                (organization) =>
                                  organization.role === "OWNER" ||
                                  organization.role === "ADMIN",
                              )
                              .map((organization) => ({
                                value: organization.id,
                                label: organization.name,
                              })),
                          ]}
                        />
                        <button
                          onClick={() => void share(connection.id)}
                          disabled={
                            busy === connection.id ||
                            !shareTarget[connection.id]
                          }
                          className="button button-primary disabled:opacity-50"
                        >
                          Share
                        </button>
                      </div>
                    )}
                  {connection.owned && (
                    <>
                      <button
                        disabled={busy === connection.id}
                        onClick={() => test(connection.id)}
                        className="rounded-lg border px-3 py-2 text-xs font-medium"
                      >
                        Test
                      </button>
                      <button
                        disabled={busy === connection.id}
                        onClick={() => remove(connection.id)}
                        className="rounded-lg border border-danger-border px-3 py-2 text-xs font-medium text-danger"
                      >
                        Remove
                      </button>
                    </>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      </main>
    </DashboardShell>
  );
}

export default function ConnectionsPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-background" />}>
      <ConnectionsPageContent />
    </Suspense>
  );
}

function OAuthConnection({
  provider,
  busy,
  close,
  connect,
}: {
  provider: OAuthProvider;
  busy: boolean;
  close: () => void;
  connect: (credentials: {
    clientId: string;
    clientSecret: string;
    botToken?: string;
  }) => void;
}) {
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [botToken, setBotToken] = useState("");
  const name = connectorDefinition(provider)!.name;
  const callbackPath = `/api/v1/connections/oauth/${provider}/callback`;
  const [callbackUrl, setCallbackUrl] = useState(callbackPath);

  useEffect(() => {
    setCallbackUrl(`${window.location.origin}${callbackPath}`);
  }, [callbackPath]);

  return (
    <section className="card mt-6 border-border-strong p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent-ink">
            Personal OAuth app
          </p>
          <h2 className="mt-1 text-xl font-medium">Connect {name}</h2>
        </div>
        <button onClick={close} className="text-sm font-medium text-secondary">
          Close
        </button>
      </div>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-secondary">
        Create an OAuth app in your{" "}
        {provider === "gmail" ||
        provider === "google-sheets" ||
        provider === "google-drive" ||
        provider === "google-calendar" ||
        provider === "google-docs" ||
        provider === "google-forms"
          ? "Google Cloud"
          : name}{" "}
        account, add the callback URL below, then paste its credentials. They
        are encrypted and used only for your connection.
      </p>
      <div className="mt-4 rounded-lg bg-background p-3">
        <span className="block text-xs font-medium uppercase tracking-wider text-subtle">
          Redirect / callback URL
        </span>
        <code className="mt-1 block break-all text-xs">{callbackUrl}</code>
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Input label="Client ID" value={clientId} onChange={setClientId} />
        <Input
          label="Client secret"
          type="password"
          value={clientSecret}
          onChange={setClientSecret}
        />
        {provider === "telegram" && (
          <div className="md:col-span-2">
            <Input
              label="App bot token (one-time setup)"
              type="password"
              value={botToken}
              onChange={setBotToken}
            />
            <p className="mt-2 text-xs text-secondary">
              Use the token for the same BotFather bot. Leave blank if it is
              already configured on the server. After setup, Connect opens
              Telegram sign-in.
            </p>
          </div>
        )}
      </div>
      <button
        type="button"
        disabled={busy || !clientId.trim() || !clientSecret.trim()}
        onClick={() =>
          connect({
            clientId: clientId.trim(),
            clientSecret: clientSecret.trim(),
            ...(provider === "telegram" && botToken.trim()
              ? { botToken: botToken.trim() }
              : {}),
          })
        }
        className="button button-primary mt-5 text-sm disabled:opacity-50"
      >
        {busy ? "Opening authorization…" : `Continue to ${name}`}
      </button>
    </section>
  );
}

function ManualConnection({
  mode,
  form,
  setForm,
  close,
  save,
  busy,
}: {
  mode: "email" | "http";
  form: Record<string, string>;
  setForm: (value: Record<string, string>) => void;
  close: () => void;
  save: () => void;
  busy: boolean;
}) {
  const set = (key: string, value: string) =>
    setForm({ ...form, [key]: value });
  return (
    <section className="card mt-6 border-border-strong p-6">
      <div className="flex justify-between">
        <h2 className="text-xl font-medium">
          New {mode === "email" ? "SMTP" : "HTTP auth"} connection
        </h2>
        <button onClick={close}>Close</button>
      </div>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <Input
          label="Connection name"
          value={form.name || ""}
          onChange={(value) => set("name", value)}
        />
        {mode === "email" ? (
          <>
            <Input
              label="SMTP host"
              value={form.host || ""}
              onChange={(value) => set("host", value)}
            />
            <Input
              label="Port"
              value={form.port || "1025"}
              onChange={(value) => set("port", value)}
            />
            <Input
              label="From email"
              value={form.from || ""}
              onChange={(value) => set("from", value)}
            />
            <Input
              label="Username (optional)"
              value={form.username || ""}
              onChange={(value) => set("username", value)}
            />
            <Input
              label="Password (optional)"
              type="password"
              value={form.password || ""}
              onChange={(value) => set("password", value)}
            />
          </>
        ) : (
          <HttpCredentials form={form} set={set} />
        )}
      </div>
      <button
        type="button"
        onClick={save}
        disabled={busy}
        className="button button-primary mt-5 text-sm disabled:opacity-50"
      >
        Save encrypted connection
      </button>
    </section>
  );
}

function HttpCredentials({
  form,
  set,
}: {
  form: Record<string, string>;
  set: (key: string, value: string) => void;
}) {
  const auth = form.authType || "NONE";
  return (
    <>
      <label className="text-xs font-medium">
        Authentication
        <Select
          label="HTTP authentication"
          value={auth}
          onChange={(value) => set("authType", value)}
          className="mt-2 w-full"
          options={[
            { value: "NONE", label: "No authentication" },
            { value: "BEARER", label: "Bearer token" },
            { value: "API_KEY", label: "API key" },
            { value: "BASIC", label: "Basic authentication" },
          ]}
        />
      </label>
      {auth === "BEARER" && (
        <Input
          label="Bearer token"
          type="password"
          value={form.token || ""}
          onChange={(value) => set("token", value)}
        />
      )}
      {auth === "API_KEY" && (
        <>
          <Input
            label="Header name"
            value={form.headerName || "X-API-Key"}
            onChange={(value) => set("headerName", value)}
          />
          <Input
            label="API key"
            type="password"
            value={form.apiKey || ""}
            onChange={(value) => set("apiKey", value)}
          />
        </>
      )}
      {auth === "BASIC" && (
        <>
          <Input
            label="Username"
            value={form.username || ""}
            onChange={(value) => set("username", value)}
          />
          <Input
            label="Password"
            type="password"
            value={form.password || ""}
            onChange={(value) => set("password", value)}
          />
        </>
      )}
    </>
  );
}
function Input({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
}) {
  return (
    <label className="text-xs font-medium">
      {label}
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-2 block w-full rounded-lg border border-border-strong px-3 py-2.5 text-sm"
      />
    </label>
  );
}
function Notice({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone: "success" | "error";
}) {
  return (
    <div
      className={`mt-5 rounded-lg border p-4 text-sm ${tone === "success" ? "border-success-border bg-success-soft text-success" : "border-danger-border bg-danger-soft text-danger"}`}
    >
      {children}
    </div>
  );
}
