import { ACTION_CATALOG, actionEvent } from "@repo/connectors/catalog";
import { ConnectorEventConfiguration } from "../../../components/ConnectorEventConfiguration";
import { actionEvents } from "../../../lib/step-wizard";
import { Select } from "../../../components/Select";
import { JonaConfiguration } from "../../../components/JonaConfiguration";
import { AppIcon } from "../../../components/AppIcon";
import type { AppConnection } from "../../../lib/types";
import { type DraftAction } from "./draft";
import { Field, TextArea, SelectField, ConnectionSelect } from "./Fields";

export function ActionConfiguration({
  action,
  onUseGmail,
  onConnectionsChange,
  phase = "configure",
  connections,
  onChange,
  onChangeApp,
  solanaWallet,
  walletBusy,
  onCreateWallet,
}: {
  action: DraftAction;
  onUseGmail?: () => void;
  onConnectionsChange: (connections: AppConnection[]) => void;
  phase?: "setup" | "configure";
  connections: AppConnection[];
  onChange: (metadata: Record<string, string>) => void;
  onChangeApp: () => void;
  solanaWallet: { publicKey: string; network: string } | null;
  walletBusy: boolean;
  onCreateWallet: () => void;
}) {
  const metadata = action.metadata;
  return (
    <div>
      {phase === "setup" && (
        <div className="mb-6 flex items-center gap-3 rounded-lg border border-border-strong p-3">
          <AppIcon app={action.app} />
          <div className="font-medium">{action.app?.name}</div>
          <button
            onClick={onChangeApp}
            className="ml-auto text-xs font-medium text-accent-ink hover:underline"
          >
            Change
          </button>
        </div>
      )}
      <div>
        {phase === "setup" && (
          <div className="mb-6 space-y-2">
            <span className="block text-xs font-medium">
              Action event <span className="text-accent">*</span>
            </span>
            <Select
              label="Action event"
              value={
                action.app?.id === "http"
                  ? metadata.method || "POST"
                  : ACTION_CATALOG[action.app?.id || ""]
                    ? actionEvent(action.app!.id, metadata)?.value || ""
                    : action.app?.id || ""
              }
              options={
                action.app?.id === "http"
                  ? ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"].map(
                      (value) => ({
                        value,
                        label: value,
                        description: `Send an HTTP ${value} request`,
                      }),
                    )
                  : ACTION_CATALOG[action.app?.id || ""]?.map((event) => ({
                      ...event,
                      group: [
                        "find_email",
                        "find_or_send",
                        "get_attachment",
                      ].includes(event.value)
                        ? "Search"
                        : "Actions",
                    })) || [
                      {
                        value: action.app?.id || "",
                        label:
                          actionEvents[action.app?.id || ""] ||
                          action.app?.name ||
                          "Choose an event",
                      },
                    ]
              }
              placeholder="Choose an event"
              searchable={Boolean(ACTION_CATALOG[action.app?.id || ""])}
              pairedChevron
              onChange={(event) => {
                if (action.app?.id === "http")
                  onChange({
                    ...metadata,
                    method: event,
                    ...(event === "GET" || event === "HEAD"
                      ? { body: "" }
                      : {}),
                  });
                else if (ACTION_CATALOG[action.app?.id || ""])
                  onChange({
                    event,
                    ...(metadata.connectionId
                      ? { connectionId: metadata.connectionId }
                      : {}),
                  });
              }}
              className="w-full"
            />
          </div>
        )}
        {phase === "configure" && (
          <p className="mb-5 text-xs leading-5 text-subtle">
            Enter a value, use Insert data, or drag a field from a previous
            step.
          </p>
        )}
        {action.app?.id === "ai" && (
          <JonaConfiguration
            metadata={metadata}
            onChange={onChange}
            section={phase}
          />
        )}
        {action.app?.id === "email" && (
          <div className="mt-5 space-y-4">
            {phase === "setup" && (
              <div className="space-y-4">
                <div className="rounded-lg border border-border-strong p-4">
                  <p className="text-sm font-medium">
                    Connect your Gmail account
                  </p>
                  <p className="mt-2 text-xs leading-5 text-secondary">
                    Use Google sign-in to send mail, create drafts, manage
                    labels, and search messages with the Gmail app.
                  </p>
                  <button
                    type="button"
                    onClick={onUseGmail}
                    className="button button-primary mt-3 w-full"
                  >
                    Use Gmail with Google sign-in
                  </button>
                </div>
                <p className="text-xs leading-5 text-secondary">
                  Email (SMTP) sends through the default mail server or a saved
                  SMTP account. For Gmail events and Google sign-in, use Gmail
                  above.
                </p>
                <ConnectionSelect
                  connectorKey="email"
                  connections={connections}
                  value={metadata.connectionId || ""}
                  optional
                  onChange={(value) =>
                    onChange({ ...metadata, connectionId: value })
                  }
                />
              </div>
            )}
            {phase === "configure" && (
              <Field
                label="To"
                value={metadata.email || ""}
                placeholder="{customer.email}"
                onChange={(value) => onChange({ ...metadata, email: value })}
              />
            )}
            {phase === "configure" && (
              <Field
                label="Subject (optional)"
                value={metadata.subject || ""}
                placeholder="FlowForge notification"
                onChange={(value) => onChange({ ...metadata, subject: value })}
              />
            )}
            {phase === "configure" && (
              <TextArea
                label="Message"
                value={metadata.body || ""}
                placeholder="Hi {customer.name}, your payment was received."
                onChange={(value) => onChange({ ...metadata, body: value })}
              />
            )}
          </div>
        )}
        {action.app?.id === "solana" && (
          <div className="mt-5 space-y-4">
            {phase === "setup" && (
              <div className="rounded-lg border border-accent-border bg-accent-soft p-4">
                <div className="text-xs font-medium uppercase tracking-[0.12em] text-accent-ink">
                  Solana devnet wallet
                </div>
                {solanaWallet ? (
                  <>
                    <div className="mt-2 break-all font-mono text-xs text-secondary">
                      {solanaWallet.publicKey}
                    </div>
                    <p className="mt-2 text-xs leading-5 text-secondary">
                      This wallet sends the SOL when the webhook runs.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-1 text-xs leading-5 text-secondary">
                      Create your FlowForge devnet wallet before publishing this
                      transfer automation.
                    </p>
                    <button
                      type="button"
                      onClick={onCreateWallet}
                      disabled={walletBusy}
                      className="button button-primary mt-3 disabled:opacity-50"
                    >
                      {walletBusy ? "Creating…" : "Create Solana wallet"}
                    </button>
                  </>
                )}
              </div>
            )}
            {phase === "configure" && (
              <Field
                label="Wallet address"
                value={metadata.address || ""}
                placeholder="{wallet.address}"
                onChange={(value) => onChange({ ...metadata, address: value })}
              />
            )}
            {phase === "configure" && (
              <Field
                label="Amount in SOL"
                value={metadata.amount || ""}
                placeholder="{payment.amount}"
                onChange={(value) => onChange({ ...metadata, amount: value })}
              />
            )}
          </div>
        )}
        {action.app?.id === "http" && (
          <div className="mt-5 space-y-4">
            {phase === "setup" && (
              <ConnectionSelect
                connectorKey="http"
                connections={connections}
                value={metadata.connectionId || ""}
                optional
                onChange={(value) =>
                  onChange({ ...metadata, connectionId: value })
                }
              />
            )}
            {phase === "configure" && (
              <SelectField
                label="Method"
                value={metadata.method || "POST"}
                options={["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]}
                onChange={(value) => onChange({ ...metadata, method: value })}
              />
            )}
            {phase === "configure" && (
              <Field
                label="HTTPS URL"
                value={metadata.url || ""}
                placeholder="https://api.example.com/items"
                onChange={(value) => onChange({ ...metadata, url: value })}
              />
            )}
            {phase === "configure" && (
              <TextArea
                label="Headers (JSON)"
                value={metadata.headers || ""}
                placeholder={'{"content-type":"application/json"}'}
                onChange={(value) => onChange({ ...metadata, headers: value })}
              />
            )}
            {phase === "configure" && (
              <TextArea
                label="Body"
                value={metadata.body || ""}
                placeholder={'{"name":"{customer.name}"}'}
                onChange={(value) => onChange({ ...metadata, body: value })}
              />
            )}
          </div>
        )}
        {ACTION_CATALOG[action.app?.id || ""] && (
          <ConnectorEventConfiguration
            app={action.app!.id}
            phase={phase}
            metadata={metadata}
            connections={connections}
            onUpdated={onConnectionsChange}
            onChange={onChange}
          />
        )}
      </div>
    </div>
  );
}
