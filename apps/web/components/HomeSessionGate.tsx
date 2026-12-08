"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { api } from "../lib/api";

/** Validate existing cookies, including refreshing expired access sessions. */
export function HomeSessionGate({
  hasSession,
  children,
}: {
  hasSession: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const [checking, setChecking] = useState(hasSession);
  useEffect(() => {
    if (!hasSession) return;
    let active = true;
    api.get("/api/v1/user/").then(
      () => {
        if (active) router.replace("/dashboard");
      },
      () => {
        if (active) setChecking(false);
      },
    );
    return () => {
      active = false;
    };
  }, [hasSession, router]);
  if (checking)
    return (
      <main className="flex min-h-screen items-center justify-center bg-background">
        <p role="status" className="text-sm text-secondary">
          Opening your workspace…
        </p>
      </main>
    );
  return children;
}
