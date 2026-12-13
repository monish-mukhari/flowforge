import {
  ACTION_CATALOG,
  connectorDefinition,
  actionEvent,
  missingScopes,
} from "@repo/connectors/catalog";
export type WizardStage = "setup" | "configure" | "test";
export type WizardRecord = {
  stage?: WizardStage;
  setup?: string;
  configure?: string;
  reviewed?: string;
  outcome?: "passed" | "skipped";
  output?: unknown;
  runId?: string;
};
export function invalidateActionReviews(
  records: Record<string, WizardRecord>,
  actionKeys: number[],
) {
  const next = { ...records };
  for (const key of actionKeys) {
    const id = `action:${key}`;
    if (!next[id]) continue;
    next[id] = {
      ...next[id],
      reviewed: undefined,
      outcome: undefined,
      output: undefined,
      runId: undefined,
    };
  }
  return next;
}
export function signature(value: unknown) {
  const text = JSON.stringify(value);
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++)
    hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return `${text.length}:${hash >>> 0}`;
}
export function wizardProgress(
  record: WizardRecord,
  setup: string,
  configure: string,
  setupErrors: string[],
  configureErrors: string[],
  needsConfigure = true,
) {
  const setupDone = setupErrors.length === 0 && record.setup === setup;
  const configureDone =
    setupDone &&
    (!needsConfigure ||
      (configureErrors.length === 0 && record.configure === configure));
  const complete =
    configureDone && record.reviewed === configure && Boolean(record.outcome);
  let stage = record.stage ?? "setup";
  if (stage !== "setup" && !setupDone) stage = "setup";
  else if (stage === "test" && !configureDone)
    stage = needsConfigure ? "configure" : "setup";
  return { setupDone, configureDone, complete, stage };
}
export const actionEvents: Record<string, string> = {
  email: "Send email",
  solana: "Transfer SOL (devnet)",
  http: "Send HTTP request",
  slack: "Send channel message",
  "google-sheets": "Append spreadsheet row",
  ai: "Generate with Jona",
};
export function actionSetupErrors(
  id: string | undefined,
  metadata: Record<string, string>,
  connections: Array<{
    id: string;
    connectorKey: string;
    status: string;
    scopes?: string[];
  }>,
  wallet: unknown,
) {
  if (!id) return ["Choose an app and action event."];
  const errors: string[] = [];
  if (ACTION_CATALOG[id]) {
    const event = actionEvent(id, metadata);
    if (!event) errors.push("Choose an action event.");
    const account = connections.find(
      (item) => item.id === metadata.connectionId && item.connectorKey === id,
    );
    if (
      event &&
      account?.status === "ACTIVE" &&
      missingScopes(account.scopes ?? [], event.scopes).length
    )
      errors.push("Reconnect the account to grant this event's permissions.");
  }
  if (id === "solana" && !wallet)
    errors.push("Create your Solana devnet wallet.");
  if (
    ["OAUTH2", "TOKEN"].includes(connectorDefinition(id)?.authType ?? "") &&
    !metadata.connectionId
  )
    errors.push("Choose a connected account.");
  if (
    metadata.connectionId &&
    !(id === "ai" && metadata.tier === "byok") &&
    !connections.some(
      (item) =>
        item.id === metadata.connectionId &&
        item.connectorKey === id &&
        item.status === "ACTIVE",
    )
  )
    errors.push("Choose an available connection for this app.");
  if (id === "ai" && metadata.tier === "byok" && !metadata.connectionId)
    errors.push("Connect or select your own AI key.");
  return errors;
}
