"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { api } from "../lib/api";
import { LoadingDots } from "./LoadingDots";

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
        <LoadingDots label="Opening your workspace" />
      </main>
    );
  return children;
}
