"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { GoogleLogin } from "../../components/GoogleLogin";
import { AuthLayout } from "../../components/AuthLayout";
import { FormField } from "../../components/FormField";
import { api, getErrorMessage } from "../../lib/api";

export default function Login() {
  const [otp, setOtp] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get(
      "verificationToken",
    );
    if (token)
      api
        .post("/api/v1/user/verify-email", { token })
        .then(() => setError("Email verified. You can now log in."))
        .catch((caught) => setError(getErrorMessage(caught)));
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      await api.post("/api/v1/user/signin", { username: email, password, otp });
      const requested = new URLSearchParams(window.location.search).get("next");
      const destination =
        requested?.startsWith("/") && !requested.startsWith("//")
          ? requested
          : "/dashboard";
      router.push(destination);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout mode="login">
      <div className="fade-up">
        <p className="text-sm font-medium uppercase tracking-[0.14em] text-accent-ink">
          Welcome back
        </p>
        <h2 className="mt-2 text-4xl font-medium tracking-[-0.03em]">
          Log in to your workspace
        </h2>
        <p className="mt-3 text-secondary">
          Pick up where your automations left off.
        </p>
        <GoogleLogin />
        <form onSubmit={submit} className="mt-8 space-y-5">
          <FormField
            label="Email address"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
          />
          <FormField
            label="Password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Your password"
          />
          <input
            aria-label="Authenticator code"
            autoComplete="one-time-code"
            className="w-full rounded border border-border-strong bg-surface p-3 text-sm"
            placeholder="Authenticator code if enabled"
            maxLength={6}
            value={otp}
            onChange={(e) => setOtp(e.target.value)}
          />
          {error && (
            <div className="rounded-lg bg-warning-soft p-3 text-sm text-warning">
              {error}
            </div>
          )}
          <div className="text-right">
            <a
              href="/forgot-password"
              className="text-sm font-medium text-accent-ink hover:underline"
            >
              Forgot password?
            </a>
          </div>
          <button
            disabled={loading}
            className="button button-primary button-large w-full disabled:opacity-60"
          >
            {loading ? "Logging in…" : "Log in"}
          </button>
        </form>
      </div>
    </AuthLayout>
  );
}
