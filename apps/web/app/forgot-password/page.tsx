"use client";

import { FormEvent, useState } from "react";
import { AuthLayout } from "../../components/AuthLayout";
import { FormField } from "../../components/FormField";
import { api, getErrorMessage } from "../../lib/api";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    try {
      const response = await api.post("/api/v1/user/forgot-password", {
        username: email,
      });
      setMessage(response.data.message);
    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }
  return (
    <AuthLayout mode="login">
      <div>
        <p className="text-sm font-medium uppercase tracking-[0.14em] text-accent-ink">
          Account recovery
        </p>
        <h2 className="mt-2 text-4xl font-medium">Reset your password</h2>
        <p className="mt-3 text-secondary">
          We will send a one-hour reset link if the account exists.
        </p>
        <form onSubmit={submit} className="mt-8 space-y-5">
          <FormField
            label="Email address"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@company.com"
          />
          {message && (
            <div className="rounded-lg bg-warning-soft p-3 text-sm text-warning">
              {message}
            </div>
          )}
          <button
            disabled={loading}
            className="button button-primary button-large w-full disabled:opacity-60"
          >
            {loading ? "Sending…" : "Send reset link"}
          </button>
        </form>
      </div>
    </AuthLayout>
  );
}
