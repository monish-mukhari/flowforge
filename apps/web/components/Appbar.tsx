"use client";

import Link from "next/link";
import { Brand } from "./Brand";

export function Appbar() {
  return (
    <header className="relative z-20 border-b border-border bg-background/90 backdrop-blur-xl">
      <div className="mx-auto flex h-[4.5rem] max-w-6xl items-center justify-between px-5">
        <Brand />
        <nav className="hidden items-center gap-8 text-sm font-medium text-secondary md:flex">
          <a href="#how-it-works" className="hover:text-foreground">
            How it works
          </a>
          <a href="#business-use-cases" className="hover:text-foreground">
            Business use cases
          </a>
          <a href="#reliability" className="hover:text-foreground">
            Reliability
          </a>
        </nav>
        <div className="flex items-center gap-2">
          <Link
            href="/login"
            className="hidden rounded-lg px-3 py-2 text-sm font-medium hover:bg-surface-strong sm:block"
          >
            Log in
          </Link>
          <Link href="/signup" className="button button-primary text-sm">
            Start free
          </Link>
        </div>
      </div>
    </header>
  );
}
