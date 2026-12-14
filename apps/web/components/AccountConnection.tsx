"use client";
import { connectorDefinition, missingScopes } from "@repo/connectors/catalog";

import { tokenApps } from "@repo/connectors/token-connections";
import { TokenConnection } from "./TokenConnection";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, getErrorMessage } from "../lib/api";
import type { AppConnection } from "../lib/types";

type Workflow = { id: string; name: string; status: string };

export function AccountConnection({
  provider,
  requiredScopes = [],
  value,
  connections,
  onChange,
  onUpdated,
}: {
  requiredScopes?: string[];
  provider: string;
  value: string;
  connections: AppConnection[];
  onChange: (id: string) => void;
  onUpdated: (connections: AppConnection[]) => void;
}) {
  const name = connectorDefinition(provider)?.name || provider;
  const tokenApp = connectorDefinition(provider)?.oauthProvider
    ? undefined
    : tokenApps.find((key) => key === provider);
  const selected = connections.find(
    (item) => item.id === value && item.connectorKey === provider,
  );
  const [choosing, setChoosing] = useState(false);
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [count, setCount] = useState<number>();
  const [dialog, setDialog] = useState<
    "rename" | "workflows" | "connect" | null
  >(null);
  const [newName, setNewName] = useState("");
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const popup = useRef<Window | null>(null);
  const operation = useRef(0);
  const selectAccount = useRef(onChange);
  const updateAccounts = useRef(onUpdated);
  selectAccount.current = onChange;
  updateAccounts.current = onUpdated;

  useEffect(() => {
    setCount(undefined);
    let active = true;
    if (value)
      void api
        .get(`/api/v1/connections/${value}/workflows`)
        .then((response) => {
          if (active) setCount(response.data.count);
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [value]);
  useEffect(() => {
    if (dialog) dialogRef.current?.showModal();
    else dialogRef.current?.close();
  }, [dialog]);
  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (!area.current?.contains(event.target as Node)) {
        setChoosing(false);
        setMenu(false);
      }
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setChoosing(false);
        setMenu(false);
      }
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
      operation.current = -1;
      popup.current?.close();
    };
  }, []);

  async function reload() {
    const response = await api.get("/api/v1/connections");
    updateAccounts.current(response.data.connections);
    return response.data.connections as AppConnection[];
  }
  async function connect(reconnect = false) {
    setChoosing(false);
    setMenu(false);
    setError("");
    setNotice("");
    if (tokenApp) {
      setDialog("connect");
      return;
    }
    const attempt = ++operation.current;
    // Open synchronously in the click handler so browsers allow the window.
    const win = window.open(
      "/connections/complete?pending=true",
      "_blank",
      "popup,width=640,height=760",
    );
    if (!win) {
      setError("Allow popups for FlowForge, then click Sign in again.");
      return;
    }
    popup.current = win;
    setBusy("connect");
    try {
      const response = await api.post(
        `/api/v1/connections/oauth/${provider}/start`,
        {
          popup: true,
          requiredScopes,
          ...(reconnect ? { reconnectConnectionId: value } : {}),
        },
      );
      if (operation.current !== attempt) return;
      win.location.href = response.data.authorizationUrl;
      // Authenticated polling also works when the provider severs window.opener.
      for (let index = 0; index < 270; index++) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        if (operation.current !== attempt) return;
        const result = await api.get(
          `/api/v1/connections/oauth/result/${response.data.flowId}`,
        );
        if (operation.current !== attempt) return;
        if (!result.data.complete) continue;
        if (result.data.error)
          throw new Error(
            result.data.error === "authorization_denied"
              ? "Sign-in was cancelled. Your existing connection has not changed."
              : "Could not connect this account. Reconnect using the original account, or add a new account instead.",
          );
        const saved = await reload();
        if (operation.current !== attempt) return;
        const account = saved.find(
          (item) =>
            item.id === result.data.connectionId &&
            item.connectorKey === provider,
        );
        if (!account)
          throw new Error(
            "The connected account is unavailable. Please try again.",
          );
        selectAccount.current(account.id);
        setNotice(reconnect ? "Account reconnected." : "Account connected.");
        return;
      }
      throw new Error("Sign-in timed out. Please try again.");
    } catch (caught) {
      if (operation.current === attempt)
        setError(
          caught instanceof Error && !("isAxiosError" in caught)
            ? caught.message
            : getErrorMessage(caught),
        );
    } finally {
      win.close();
      if (operation.current === attempt) {
        setBusy("");
        popup.current = null;
      }
    }
  }
  async function test() {
    setMenu(false);
    setBusy("test");
    setError("");
    setNotice("");
    try {
      await api.post(`/api/v1/connections/${value}/test`);
      await reload();
      setNotice("Connection is working.");
    } catch (caught) {
      setError(getErrorMessage(caught));
      await reload().catch(() => {});
    } finally {
      setBusy("");
    }
  }
  async function showWorkflows() {
    setMenu(false);
    setBusy("workflows");
    setError("");
    try {
      const response = await api.get(`/api/v1/connections/${value}/workflows`);
      setWorkflows(response.data.workflows);
      setCount(response.data.count);
      setDialog("workflows");
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusy("");
    }
  }
  async function rename() {
    setBusy("rename");
    setError("");
    try {
      await api.patch(`/api/v1/connections/${value}`, { name: newName.trim() });
      await reload();
      setDialog(null);
      setNotice("Connection renamed.");
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusy("");
    }
  }
  const accounts = connections.filter(
    (item) =>
      item.connectorKey === provider && (!tokenApp || item.status === "ACTIVE"),
  );
  const matching = accounts.filter((item) =>
    `${item.name} ${item.externalAccountName || ""}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <div ref={area} className="relative space-y-3">
      <span className="block text-xs font-medium">
        Account <span className="text-accent">*</span>
      </span>
      <div className="flex items-center gap-2 rounded-lg border border-border-strong p-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm" title={selected?.name}>
            {selected?.name || `Connect ${name}`}
          </p>
          {selected && (
            <p className="mt-1 truncate text-xs text-subtle">
              {selected.status !== "ACTIVE"
                ? tokenApp
                  ? "Choose another account or test this connection."
                  : "Needs attention. Reconnect this account."
                : count !== undefined
                  ? `Used in ${count} workflow${count === 1 ? "" : "s"}`
                  : selected.externalAccountName}
            </p>
          )}
        </div>
        {selected ? (
          <>
            <button
              type="button"
              className="rounded border border-border px-2 py-1 text-xs disabled:opacity-40"
              disabled={Boolean(busy)}
              aria-expanded={choosing}
              onClick={() => {
                setChoosing(!choosing);
                setMenu(false);
                setQuery("");
              }}
            >
              Change
            </button>
            <button
              type="button"
              aria-label="Account options"
              aria-expanded={menu}
              disabled={Boolean(busy)}
              className="rounded border border-border px-2 py-1 text-xs disabled:opacity-40"
              onClick={() => {
                setMenu(!menu);
                setChoosing(false);
              }}
            >
              ⋮
            </button>
          </>
        ) : (
          <button
            type="button"
            className="button button-primary shrink-0 !min-h-8 !px-3 !py-1 text-xs"
            disabled={Boolean(busy)}
            onClick={() => {
              setQuery("");
              if (accounts.length) setChoosing(!choosing);
              else void connect();
            }}
          >
            Sign in
          </button>
        )}
      </div>
      {choosing && (
        <div className="rounded-lg border border-border-strong bg-surface p-2 shadow-lg">
          <input
            autoFocus
            aria-label="Search accounts"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search accounts"
            className="mb-2 w-full rounded border border-border-strong bg-surface px-3 py-2 text-sm"
          />
          <div
            className="max-h-52 overflow-auto"
            role="group"
            aria-label="Saved accounts"
          >
            {matching.map((item) => (
              <button
                type="button"
                key={item.id}
                className={`block w-full rounded p-3 text-left text-xs hover:bg-surface-strong ${item.id === value ? "bg-accent-soft" : ""}`}
                onClick={() => {
                  onChange(item.id);
                  setChoosing(false);
                  setError("");
                  setNotice("");
                }}
              >
                <span className="block truncate font-medium">
                  {item.id === value ? "✓ " : ""}
                  {item.name}
                </span>
                <span className="mt-1 block truncate text-subtle">
                  {item.externalAccountName}
                  {item.status !== "ACTIVE" ? " · Reconnect required" : ""}
                  {item.owned === false ? " · Shared account" : ""}
                </span>
              </button>
            ))}
            {!matching.length && (
              <p className="p-3 text-xs text-subtle">No matching accounts.</p>
            )}
          </div>
          <button
            type="button"
            className="button button-primary mt-2 w-full"
            onClick={() => void connect()}
          >
            + Connect a new account
          </button>
        </div>
      )}
      {menu && selected && (
        <div
          className="absolute right-0 z-30 min-w-52 rounded-lg border border-border bg-surface p-1 shadow-xl"
          role="group"
          aria-label="Account management"
        >
          <button
            type="button"
            className="block w-full rounded px-3 py-2 text-left text-xs hover:bg-surface-strong"
            onClick={() => void showWorkflows()}
          >
            View workflows
          </button>
          {selected.owned !== false ? (
            <>
              <button
                type="button"
                className="block w-full rounded px-3 py-2 text-left text-xs hover:bg-surface-strong"
                onClick={() => void test()}
              >
                Test connection
              </button>
              {!tokenApp && (
                <button
                  type="button"
                  className="block w-full rounded px-3 py-2 text-left text-xs hover:bg-surface-strong"
                  onClick={() => void connect(true)}
                >
                  Reconnect
                </button>
              )}
              <button
                type="button"
                className="block w-full rounded px-3 py-2 text-left text-xs hover:bg-surface-strong"
                onClick={() => {
                  setMenu(false);
                  setNewName(selected.name);
                  setDialog("rename");
                }}
              >
                Edit connection name
              </button>
            </>
          ) : (
            <p className="max-w-56 px-3 py-2 text-xs text-subtle">
              The owner manages this shared account.
            </p>
          )}
        </div>
      )}
      {selected &&
        !tokenApp &&
        missingScopes(selected.scopes, requiredScopes).length > 0 && (
          <div className="rounded border border-warning-border bg-warning-soft p-3 text-xs">
            <p>This event needs additional account permissions.</p>
            <button
              type="button"
              disabled={Boolean(busy) || selected.owned === false}
              className="mt-2 text-accent underline"
              onClick={() => void connect(true)}
            >
              Reconnect to grant access
            </button>
          </div>
        )}
      {busy === "connect" && (
        <div className="text-xs text-secondary">
          Finish signing in in the popup.{" "}
          <button
            type="button"
            className="text-accent underline"
            onClick={() => {
              operation.current++;
              popup.current?.close();
              setBusy("");
              setNotice(
                "Stopped waiting for sign-in. Any completed authorization will appear in Connections.",
              );
            }}
          >
            Cancel
          </button>
        </div>
      )}
      {busy && busy !== "connect" && (
        <p role="status" className="text-xs text-secondary">
          Working…
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs leading-5 text-danger">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-xs text-success">
          {notice}
        </p>
      )}
      <p className="pt-2 text-xs leading-5 text-secondary">
        {provider === "telegram" && (
          <>
            To receive messages, open the connected bot in Telegram and press
            Start or allow it to send messages.{" "}
          </>
        )}
        Connect {name} so FlowForge can perform this action for you. Credentials
        are encrypted at rest. You can{" "}
        <Link
          href="/connections"
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          manage your connected accounts
        </Link>{" "}
        at any time.
      </p>
      <dialog
        ref={dialogRef}
        onCancel={() => setDialog(null)}
        className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-xl border border-border bg-surface p-6 text-foreground shadow-xl backdrop:bg-black/40"
      >
        <div className="mb-5 flex items-center justify-between gap-3">
          <h3 className="font-medium">
            {dialog === "connect"
              ? "Connect " + name
              : dialog === "rename"
                ? "Edit connection name"
                : "Workflows using this account"}
          </h3>
          <button
            type="button"
            aria-label="Close account dialog"
            onClick={() => setDialog(null)}
          >
            ✕
          </button>
        </div>
        {dialog === "connect" && tokenApp ? (
          <TokenConnection
            app={tokenApp}
            onClose={() => setDialog(null)}
            onSave={(connection) => {
              onUpdated([...connections, connection]);
              onChange(connection.id);
              setDialog(null);
              setNotice("Connection saved.");
            }}
          />
        ) : dialog === "rename" ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void rename();
            }}
          >
            <label className="block text-xs">
              Connection name
              <input
                autoFocus
                maxLength={120}
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                className="mt-2 w-full rounded border border-border-strong bg-surface px-3 py-2 text-sm"
              />
            </label>
            <button
              type="submit"
              disabled={!newName.trim() || Boolean(busy)}
              className="button button-primary mt-4 w-full"
            >
              {busy === "rename" ? "Saving…" : "Save name"}
            </button>
            {error && (
              <p role="alert" className="mt-3 text-xs text-danger">
                {error}
              </p>
            )}
          </form>
        ) : (
          <div className="max-h-80 space-y-3 overflow-auto">
            {workflows.length ? (
              workflows.map((item) => (
                <Link
                  key={item.id}
                  href={`/zap/${item.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="block rounded border border-border p-3 text-sm hover:bg-surface-strong"
                >
                  {item.name || "Untitled workflow"}
                  <span className="mt-1 block text-xs text-subtle">
                    {item.status}
                  </span>
                </Link>
              ))
            ) : (
              <p className="text-sm text-secondary">
                No saved workflows use this account yet.
              </p>
            )}
            {count !== undefined && count > workflows.length && (
              <p className="text-xs text-subtle">
                Showing the first {workflows.length} workflows.
              </p>
            )}
          </div>
        )}
      </dialog>
    </div>
  );
}
