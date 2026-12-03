import Link from "next/link";
import { Brand } from "./Brand";

export function AuthLayout({
  mode,
  children,
}: {
  mode: "login" | "signup";
  children: React.ReactNode;
}) {
  const login = mode === "login";
  return (
    <main className="grid min-h-screen lg:grid-cols-[1.05fr_0.95fr]">
      <section className="relative hidden overflow-hidden border-r border-border bg-chrome p-12 text-foreground lg:flex lg:flex-col">
        <Brand inverse />
        <div className="my-auto max-w-xl">
          <span className="text-sm font-medium uppercase tracking-[0.16em] text-accent-ink">
            Build once. Run automatically.
          </span>
          <h1 className="mt-5 text-5xl font-medium leading-[1.02] tracking-[-0.03em]">
            Your next repetitive task should be your last.
          </h1>
          <p className="mt-6 text-lg leading-8 text-secondary">
            Connect webhooks to real actions with a visual workflow builder and
            a durable event pipeline underneath.
          </p>
        </div>
        <div className="flex gap-6 text-sm text-subtle">
          <span>Webhook triggers</span>
          <span>Ordered actions</span>
          <span>Durable delivery</span>
        </div>
      </section>
      <section className="flex flex-col bg-background p-5 sm:p-10">
        <div className="flex items-center justify-between lg:justify-end">
          <div className="lg:hidden">
            <Brand />
          </div>
          <p className="text-sm text-secondary">
            {login ? "New here?" : "Already have an account?"}{" "}
            <Link
              className="font-medium text-accent-ink hover:underline"
              href={login ? "/signup" : "/login"}
            >
              {login ? "Create an account" : "Log in"}
            </Link>
          </p>
        </div>
        <div className="m-auto w-full max-w-md py-12">{children}</div>
      </section>
    </main>
  );
}
