import { runGmailTrigger } from "./google/gmail/poll";
import { runSheetsTrigger } from "./google/sheets/poll";
import type { Zap, WorkflowVersion } from "@prisma/client";
type Poller = (zap: Zap, version: WorkflowVersion) => Promise<void>;
const pollers: Readonly<Record<string, Poller>> = {
  gmail: runGmailTrigger,
  "google-sheets": runSheetsTrigger,
};
export async function runRegisteredTrigger(
  key: string | undefined,
  zap: Zap,
  version: WorkflowVersion,
) {
  const poller = key ? pollers[key] : undefined;
  if (!poller) return false;
  await poller(zap, version);
  return true;
}
