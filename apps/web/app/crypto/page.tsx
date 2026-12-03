"use client";

import { useEffect, useState } from "react";
import { AppIcon } from "../../components/AppIcon";
import { PageHeader } from "../../components/PageHeader";
import { DashboardShell } from "../../components/DashboardShell";
import { api, getErrorMessage } from "../../lib/api";

type Wallet = { publicKey: string; network: string; balanceSol: number };

export default function CryptoPage() {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .get("/api/v1/user/solana-wallet")
      .then((response) => setWallet(response.data.wallet))
      .catch((caught) => setError(getErrorMessage(caught)));
  }, []);

  async function createWallet() {
    setBusy(true);
    setError("");
    try {
      const response = await api.post("/api/v1/user/solana-wallet");
      setWallet({ ...response.data.wallet, balanceSol: 0 });
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <DashboardShell>
      <main className="workspace-page">
        <PageHeader title="Crypto settings" />

        {error && (
          <div className="mt-6 rounded-lg border border-danger-border bg-danger-soft p-4 text-sm text-danger">
            {error}
          </div>
        )}

        {!wallet ? (
          <section className="card relative mt-8 overflow-hidden border-accent-border p-7 sm:p-10">
            <div className="pointer-events-none absolute right-[-80px] top-[-100px] h-72 w-72 rounded-full bg-accent-soft blur-3xl" />
            <div className="relative max-w-xl">
              <AppIcon app={{ id: "solana", name: "Solana" }} size="lg" />
              <h2 className="mt-6 text-2xl font-medium tracking-[-0.03em]">
                Create your execution wallet
              </h2>
              <p className="mt-3 text-sm leading-6 text-secondary">
                Create a dedicated devnet wallet to enable SOL transfers in
                automations. Fund it with devnet SOL before publishing a
                transfer workflow.
              </p>
              <button
                type="button"
                onClick={() => void createWallet()}
                disabled={busy}
                className="button button-primary mt-7 text-sm disabled:opacity-50"
              >
                {busy ? "Creating…" : "Create Solana wallet"}
              </button>
            </div>
          </section>
        ) : (
          <section className="mt-8 grid gap-5 lg:grid-cols-[1.45fr_0.75fr]">
            <div className="card p-6 sm:p-7">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium uppercase tracking-[0.12em] text-subtle">
                    Execution wallet
                  </p>
                  <h2 className="mt-1 text-xl font-medium">Wallet details</h2>
                </div>
                <span className="rounded-full bg-success-soft px-3 py-1 text-xs font-medium capitalize text-success">
                  {wallet.network}
                </span>
              </div>
              <p className="mt-7 text-xs font-medium uppercase tracking-[0.12em] text-subtle">
                Public address
              </p>
              <div className="mt-2 break-all rounded-lg border border-border bg-surface-muted p-4 font-mono text-sm leading-6 text-secondary">
                {wallet.publicKey}
              </div>
              <div className="mt-5 flex items-start gap-3 rounded-lg bg-accent-soft p-4 text-xs leading-5 text-secondary">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface font-medium text-accent-ink">
                  i
                </span>
                Only the public address is shown. The encrypted signing key is
                managed securely by FlowForge.
              </div>
            </div>

            <div className="rounded-lg bg-chrome p-6 text-foreground shadow-none sm:p-7">
              <p className="text-xs font-medium uppercase tracking-[0.12em] text-subtle">
                Available balance
              </p>
              <div className="mt-4 text-4xl font-medium tracking-[-0.04em]">
                {wallet.balanceSol.toFixed(4)}
                <span className="ml-2 text-lg text-secondary">SOL</span>
              </div>
              <p className="mt-3 text-sm leading-6 text-secondary">
                Devnet funds available for workflow transfers.
              </p>
              <a
                href={`https://explorer.solana.com/address/${wallet.publicKey}?cluster=devnet`}
                target="_blank"
                rel="noreferrer"
                className="button button-secondary mt-8 text-sm hover:bg-surface/10"
              >
                View on Explorer
              </a>
            </div>
          </section>
        )}
      </main>
    </DashboardShell>
  );
}
