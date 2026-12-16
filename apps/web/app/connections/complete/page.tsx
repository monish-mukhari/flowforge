"use client";
import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { Brand } from "../../../components/Brand";

function Complete() {
  const params = useSearchParams();
  const pending = params.get("pending") === "true";
  const success = ["true", "1"].includes(params.get("success") ?? "");
  useEffect(() => {
    if (!success) return;
    const timer = setTimeout(() => window.close(), 1200);
    return () => clearTimeout(timer);
  }, [success]);
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-6 px-6 text-center">
      <Brand />
      <h1 className="text-2xl font-medium">
        {pending
          ? "Opening sign-in…"
          : success
            ? "Account connected"
            : "Account not connected"}
      </h1>
      <p className="text-sm leading-6 text-secondary">
        {pending
          ? "Your app's sign-in page will open in this window."
          : success
            ? "Your account is ready in the workflow builder. You can close this window."
            : "Return to the workflow builder and try again. Your existing connection has not changed."}
      </p>
      {!pending && (
        <button
          type="button"
          className="button button-primary"
          onClick={() => window.close()}
        >
          Close window
        </button>
      )}
    </main>
  );
}
export default function ConnectionCompletePage() {
  return (
    <Suspense>
      <Complete />
    </Suspense>
  );
}
