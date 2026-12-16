"use client";

import { useState } from "react";
import { SecurityControls } from "../../../components/SecurityControls";
import { PageHeader } from "../../../components/PageHeader";
import { api, getErrorMessage } from "../../../lib/api";

export default function SecuritySettingsPage() {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const fieldClass =
    "mt-2 h-10 w-full rounded border border-border-strong bg-surface px-3 text-sm outline-none focus:border-accent";
  return (
    <main className="workspace-page">
      <PageHeader title="Security" />
      <p className="mt-2 text-sm text-secondary">Keep your account secure.</p>
      <section className="card mt-6 max-w-3xl p-5 sm:p-7">
        <h2 className="text-lg font-medium">Change password</h2>
        <p className="mt-2 max-w-xl text-sm leading-6 text-secondary">
          Use at least 10 characters. Changing your password signs out your
          other sessions.
        </p>
        <form
          className="mt-6 max-w-xl space-y-5"
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            setError("");
            setMessage("");
            if (password !== confirmation) {
              setError("The new passwords do not match.");
              return;
            }
            if (current === password) {
              setError(
                "Choose a different password from your current password.",
              );
              return;
            }
            setBusy(true);
            try {
              const response = await api.post("/api/v1/user/change-password", {
                currentPassword: current,
                newPassword: password,
              });
              setCurrent("");
              setPassword("");
              setConfirmation("");
              setMessage(response.data.message);
            } catch (caught) {
              setError(getErrorMessage(caught));
            } finally {
              setBusy(false);
            }
          }}
        >
          <div>
            <label
              htmlFor="current-password"
              className="block text-sm font-medium"
            >
              Current password
            </label>
            <input
              id="current-password"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(event) => {
                setCurrent(event.target.value);
                setMessage("");
              }}
              required
              maxLength={128}
              readOnly={busy}
              className={fieldClass}
            />
          </div>
          <div>
            <label htmlFor="new-password" className="block text-sm font-medium">
              New password
            </label>
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                setMessage("");
              }}
              required
              minLength={10}
              maxLength={128}
              readOnly={busy}
              className={fieldClass}
            />
          </div>
          <div>
            <label
              htmlFor="confirm-password"
              className="block text-sm font-medium"
            >
              Confirm new password
            </label>
            <input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirmation}
              onChange={(event) => {
                setConfirmation(event.target.value);
                setMessage("");
              }}
              required
              minLength={10}
              maxLength={128}
              readOnly={busy}
              className={fieldClass}
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          {message && (
            <p role="status" className="text-sm text-success">
              {message}
            </p>
          )}
          <button
            type="submit"
            className="button button-primary min-w-36"
            disabled={busy || !current || !password || !confirmation}
          >
            {busy ? "Changing…" : "Change password"}
          </button>
        </form>
      </section>
      <SecurityControls />
    </main>
  );
}
