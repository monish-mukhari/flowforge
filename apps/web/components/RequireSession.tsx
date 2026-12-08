"use client";

import { isAxiosError } from "axios";
import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { api, getErrorMessage } from "../lib/api";

export function RequireSession({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [status, setStatus] = useState<"checking" | "ready" | "error">(
    "checking",
  );
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setStatus("checking");
    api.get("/api/v1/user/").then(
      () => {
        if (active) setStatus("ready");
      },
      (caught) => {
        if (!active) return;
        if (isAxiosError(caught) && caught.response?.status === 401) {
          const next =
            window.location.pathname +
            window.location.search +
            window.location.hash;
          router.replace(`/login?next=${encodeURIComponent(next)}`);
        } else {
          setError(getErrorMessage(caught));
          setStatus("error");
        }
      },
    );
    return () => {
      active = false;
    };
  }, [router, attempt]);
  if (status === "ready") return children;
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-5">
      <div className="max-w-md text-center">
        {status === "checking" ? (
          <p role="status" className="text-sm text-secondary">
            Checking your session…
          </p>
        ) : (
          <>
            <p role="alert" className="text-sm text-secondary">
              {error}
            </p>
            <button
              className="button button-primary mt-4"
              onClick={() => setAttempt((current) => current + 1)}
            >
              Try again
            </button>
          </>
        )}
      </div>
    </main>
  );
}
