import { createHash } from "node:crypto";
import { callbackUrl } from "./oauth-client";
export function openRouterAuthorization(state: string, verifier: string) {
  const callback = new URL(callbackUrl("openrouter"));
  callback.searchParams.set("state", state);
  return new URLSearchParams({
    callback_url: callback.href,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  });
}
export async function exchangeOpenRouter(code: string, verifier: string) {
  if (!verifier) throw new Error("Missing OpenRouter verifier.");
  const response = await fetch("https://openrouter.ai/api/v1/auth/keys", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code,
      code_verifier: verifier,
      code_challenge_method: "S256",
    }),
    signal: AbortSignal.timeout(10000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("OpenRouter declined the connection.");
  const { key } = (await response.json()) as { key?: string };
  if (!key) throw new Error("OpenRouter returned no grant.");
  const hash = createHash("sha256").update(key).digest("hex");
  return {
    credentials: { accessToken: key, refreshToken: undefined },
    externalAccountId: hash,
    externalAccountName: "OpenRouter " + hash.slice(0, 8),
    scopes: [],
    expiresAt: null,
  };
}
