"use client";
import { useEffect, useState } from "react";
import { api, getErrorMessage } from "../lib/api";

const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
const stateKey = "flowforge-google-state";
const verifierKey = "flowforge-google-verifier";
export function GoogleLogin({ link = false }: { link?: boolean }) {
  const [client, setClient] = useState("");
  const [grant, setGrant] = useState<{
    code: string;
    verifier: string;
    link: boolean;
  }>();
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void api
      .get("/api/v1/user/google-client")
      .then((r) => setClient(r.data.clientId ?? ""))
      .catch(() => {});
    if (link) return;
    const query = new URLSearchParams(location.search);
    const code = query.get("code"),
      state = query.get("state"),
      verifier = sessionStorage.getItem(verifierKey);
    if (!code || !state) return;
    history.replaceState(null, "", "/login");
    if (state !== sessionStorage.getItem(stateKey) || !verifier) {
      setError("Google sign-in expired. Start again.");
      return;
    }
    sessionStorage.removeItem(stateKey);
    sessionStorage.removeItem(verifierKey);
    setGrant({ code, verifier, link: state.startsWith("link-") });
  }, [link]);
  async function start() {
    const state = (link ? "link-" : "login-") + crypto.randomUUID();
    const verifier = encode(crypto.getRandomValues(new Uint8Array(48)));
    const challenge = encode(
      new Uint8Array(
        await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(verifier),
        ),
      ),
    );
    sessionStorage.setItem(stateKey, state);
    sessionStorage.setItem(verifierKey, verifier);
    const params = new URLSearchParams({
      state,
      client_id: client,
      redirect_uri: location.origin + "/login",
      response_type: "code",
      scope: "openid email",
      prompt: "select_account",
      code_challenge_method: "S256",
      code_challenge: challenge,
    });
    location.assign("https://accounts.google.com/o/oauth2/v2/auth?" + params);
  }
  async function finish() {
    if (!grant || busy) return;
    setBusy(true);
    try {
      await api.post(
        grant.link ? "/api/v1/user/security" : "/api/v1/user/google-login",
        { ...grant, action: "link", otp, password },
      );
      location.replace(grant.link ? "/settings/security" : "/dashboard");
    } catch (e) {
      setGrant(undefined);
      setError(getErrorMessage(e) + " Start Google sign-in again.");
    } finally {
      setPassword("");
      setOtp("");
      setBusy(false);
    }
  }
  if (!client && !grant && !error) return null;
  return (
    <div className="my-4 space-y-3 text-sm">
      {grant && (
        <>
          <p>
            {grant.link
              ? "Confirm your FlowForge password to link Google."
              : "Confirm your Google login."}
          </p>
          {grant.link && (
            <input
              className="w-full rounded border bg-surface p-2"
              type="password"
              autoComplete="current-password"
              aria-label="Link password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
          <input
            aria-label="Google login authenticator code"
            className="w-full rounded border bg-surface p-2"
            placeholder="Authenticator code if enabled"
            autoComplete="one-time-code"
            value={otp}
            onChange={(e) => setOtp(e.target.value)}
          />
        </>
      )}
      <button
        type="button"
        disabled={busy}
        className="button button-secondary w-full"
        onClick={() => void (grant ? finish() : start())}
      >
        {grant
          ? "Confirm"
          : link
            ? "Link Google account"
            : "Continue with Google"}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
