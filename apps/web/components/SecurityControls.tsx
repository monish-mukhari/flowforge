"use client";
import { useEffect, useState } from "react";
import { api, getErrorMessage } from "../lib/api";
import { GoogleLogin } from "./GoogleLogin";

type Security = {
  google: boolean;
  sessions: { id: string; current: boolean; createdAt: string }[];
  keys: { id: string; name: string; expiresAt: string }[];
};
const url = "/api/v1/user/security";
export function SecurityControls() {
  const [data, setData] = useState<Security>();
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    setData((await api.get<Security>(url)).data);
  }
  useEffect(() => {
    void load().catch((e) => setError(getErrorMessage(e)));
  }, []);
  async function change(action: string, id?: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    setKey("");
    try {
      const result = await api.post(
        id ? url + "/revoke" : url,
        id ? { id, kind: action } : { action, password, name },
      );
      setKey(result.data.key ?? "");
      await load();
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setPassword("");
      setBusy(false);
    }
  }
  const button = (label: string, action: string, id?: string) => (
    <button
      type="button"
      disabled={busy || (!id && !password)}
      className="button button-secondary text-sm disabled:opacity-50"
      onClick={() => void change(action, id)}
    >
      {label}
    </button>
  );
  const field = "input w-full";
  return (
    <section className="card mt-6 max-w-3xl space-y-4 p-5 text-sm sm:p-7">
      <h2 className="text-lg font-medium">Sign-in and API access</h2>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {data && (
        <>
          <p>Confirm account changes with your current password.</p>
          <input
            aria-label="Confirm password for security changes"
            className={field}
            type="password"
            placeholder="Current password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {data.google ? (
            button("Unlink Google", "unlink")
          ) : (
            <GoogleLogin link />
          )}
          <h3 className="font-medium">Active sessions</h3>
          {data.sessions.map((s) => (
            <div className="flex items-center justify-between gap-2" key={s.id}>
              {new Date(s.createdAt).toLocaleString()}
              {s.current ? "This session" : button("Sign out", "session", s.id)}
            </div>
          ))}
          <h3 className="font-medium">Read-only API keys</h3>
          <p>
            Keys expire after 90 days. Use a bearer key with GET
            /api/v1/public/workflows.
          </p>
          <input
            aria-label="Key name"
            className={field}
            placeholder="Key name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {button("Create read key", "key")}
          {key && (
            <p className="break-all">
              Copy this key now. It appears only once. <code>{key}</code>
            </p>
          )}
          {data.keys.map((k) => (
            <div className="flex flex-wrap justify-between gap-2" key={k.id}>
              {k.name} - expires {new Date(k.expiresAt).toLocaleDateString()}
              {button("Revoke", "key", k.id)}
            </div>
          ))}
        </>
      )}
    </section>
  );
}
