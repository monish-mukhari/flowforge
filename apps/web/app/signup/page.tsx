"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthLayout } from "../../components/AuthLayout";
import { FormField } from "../../components/FormField";
import { api, getErrorMessage } from "../../lib/api";

export default function Signup() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      await api.post("/api/v1/user/signup", {
        name,
        username: email,
        password,
      });
      const requested = new URLSearchParams(window.location.search).get("next");
      const next =
        requested?.startsWith("/") && !requested.startsWith("//")
          ? requested
          : "";
      router.push(
        `/login?created=1${next ? `&next=${encodeURIComponent(next)}` : ""}`,
      );
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout mode="signup">
      <div className="fade-up">
        <p className="text-sm font-medium uppercase tracking-[0.14em] text-accent-ink">
          Get started free
        </p>
        <h2 className="mt-2 text-4xl font-medium tracking-[-0.03em]">
          Create your workspace
        </h2>
        <p className="mt-3 text-secondary">
          Your first automated workflow is a few clicks away.
        </p>
        <form onSubmit={submit} className="mt-8 space-y-5">
          <FormField
            label="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Monish Mukhari"
          />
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
            placeholder="At least 10 characters"
            hint="Use 10 or more characters."
          />
          {error && (
            <div className="rounded-lg bg-danger-soft p-3 text-sm text-danger">
              {error}
            </div>
          )}
          <button
            disabled={loading}
            className="button button-primary button-large w-full disabled:opacity-60"
          >
            {loading ? "Creating account…" : "Create free account"}
          </button>
        </form>
      </div>
    </AuthLayout>
  );
}
