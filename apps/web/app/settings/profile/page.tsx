"use client";

import { useEffect, useState } from "react";
import { PageHeader } from "../../../components/PageHeader";
import { api, getErrorMessage } from "../../../lib/api";

type Profile = { name: string; email: string };

export default function ProfileSettingsPage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void api
      .get("/api/v1/user/")
      .then((response) => {
        if (!active) return;
        setProfile(response.data.user);
        setName(response.data.user.name);
      })
      .catch((caught) => {
        if (active) setError(getErrorMessage(caught));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  return (
    <main className="workspace-page">
      <PageHeader title="My profile" />
      <p className="mt-2 text-sm text-secondary">
        Manage your personal account information.
      </p>
      <section className="card mt-6 max-w-3xl p-5 sm:p-7">
        {loading ? (
          <p role="status" className="text-sm text-secondary">
            Loading your profile…
          </p>
        ) : profile ? (
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              if (
                busy ||
                name.trim().length < 2 ||
                name.trim() === profile.name
              )
                return;
              setBusy(true);
              setError("");
              setSaved(false);
              try {
                const response = await api.patch("/api/v1/user/profile", {
                  name: name.trim(),
                });
                setProfile(response.data.user);
                setName(response.data.user.name);
                setSaved(true);
                window.dispatchEvent(new Event("flowforge:profile-updated"));
              } catch (caught) {
                setError(getErrorMessage(caught));
              } finally {
                setBusy(false);
              }
            }}
          >
            <div className="mb-7 flex min-w-0 items-center gap-4">
              <span
                className="profile-avatar h-14 w-14 text-lg"
                aria-hidden="true"
              >
                {profile.name.trim().charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0">
                <h2 className="break-words text-lg font-medium">
                  {profile.name}
                </h2>
                <p className="mt-1 text-sm text-secondary">Personal account</p>
              </div>
            </div>
            <div className="max-w-xl space-y-5">
              <div>
                <label
                  htmlFor="profile-email"
                  className="block text-sm font-medium"
                >
                  Email
                </label>
                <input
                  id="profile-email"
                  type="email"
                  autoComplete="email"
                  value={profile.email}
                  readOnly
                  className="mt-2 h-10 w-full rounded border border-border bg-surface-muted px-3 text-sm text-secondary"
                  aria-describedby="profile-email-help"
                />
                <p id="profile-email-help" className="mt-2 text-xs text-subtle">
                  Your sign-in email address.
                </p>
              </div>
              <div>
                <label
                  htmlFor="profile-name"
                  className="block text-sm font-medium"
                >
                  Full name
                </label>
                <input
                  id="profile-name"
                  autoComplete="name"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    setSaved(false);
                  }}
                  minLength={2}
                  maxLength={100}
                  required
                  readOnly={busy}
                  className="mt-2 h-10 w-full rounded border border-border-strong bg-surface px-3 text-sm outline-none focus:border-accent"
                />
              </div>
              {error && (
                <p role="alert" className="text-sm text-danger">
                  {error}
                </p>
              )}
              {saved && (
                <p role="status" className="text-sm text-success">
                  Profile updated.
                </p>
              )}
              <button
                type="submit"
                className="button button-primary min-w-32"
                disabled={
                  busy || name.trim().length < 2 || name.trim() === profile.name
                }
              >
                {busy ? "Saving…" : "Save changes"}
              </button>
            </div>
          </form>
        ) : (
          <div>
            <p role="alert" className="text-sm text-danger">
              {error || "Could not load your profile."}
            </p>
            <button
              type="button"
              className="button button-secondary mt-4"
              onClick={() => setAttempt((value) => value + 1)}
            >
              Try again
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
