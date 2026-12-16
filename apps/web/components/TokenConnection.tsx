"use client";
import { useState } from "react";
import {
  tokenCredential,
  type TokenApp,
} from "@repo/connectors/token-connections";
import { connectorDefinition } from "@repo/connectors/catalog";
import { api, getErrorMessage } from "../lib/api";
import type { AppConnection } from "../lib/types";

export function TokenConnection({
  app,
  onSave,
  onClose,
}: {
  app: TokenApp;
  onSave: (connection: AppConnection) => void;
  onClose?: () => void;
}) {
  const credential = tokenCredential(app);
  const [name, setName] = useState(connectorDefinition(app)!.name);
  const [secret, setToken] = useState("");
  const [user, setUser] = useState("");
  const [database, setDatabase] = useState("");
  const isDatabase = app === "postgresql" || app === "mysql";
  const token = isDatabase
    ? JSON.stringify({ user, database, password: secret })
    : secret;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (!credential.valid(token.trim())) {
      setError("Enter a valid " + credential.label + ".");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await api.post("/api/v1/connections", {
        connectorKey: app,
        name: name.trim(),
        credentials: { token: token.trim() },
      });
      setToken("");
      onSave(response.data.connection);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  const style =
    "mt-2 block w-full rounded border border-border-strong bg-surface px-3 py-2.5 text-sm outline-none focus:border-accent";
  return (
    <div className="mt-4 space-y-4 rounded border border-border p-4">
      {!isDatabase && (
        <p className="text-sm text-secondary">
          This integration uses a provider API key. You can use Anthropic, Groq
          and other supported models through OpenRouter if you prefer signing in
          with an account.
        </p>
      )}
      <label className="block text-xs font-medium">
        Connection name
        <input
          className={style}
          value={name}
          maxLength={120}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {isDatabase && (
        <>
          <label className="block text-xs font-medium">
            Database
            <input
              className={style}
              value={database}
              onChange={(e) => setDatabase(e.target.value)}
            />
          </label>
          <label className="block text-xs font-medium">
            Username
            <input
              className={style}
              autoComplete="username"
              value={user}
              onChange={(e) => setUser(e.target.value)}
            />
          </label>
        </>
      )}
      <label className="block text-xs font-medium">
        {isDatabase ? "Password" : credential.label}
        <input
          className={style}
          autoComplete="new-password"
          type="password"
          value={secret}
          onChange={(e) => setToken(e.target.value)}
        />
      </label>
      <p className="text-xs leading-5 text-secondary">{credential.help}</p>
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="button button-primary text-sm disabled:opacity-50"
          onClick={() => void save()}
          disabled={
            busy ||
            !name.trim() ||
            !secret ||
            (isDatabase && (!database.trim() || !user.trim()))
          }
        >
          {busy ? "Saving…" : "Save encrypted connection"}
        </button>
        {onClose && (
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="text-xs text-secondary underline"
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
