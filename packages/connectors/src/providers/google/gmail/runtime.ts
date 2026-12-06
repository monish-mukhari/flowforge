import type { ConnectorRuntime } from "../../../runtime-types";
import { executeGmailAction } from "./execute";
import { gmailOptions } from "./options";
import { GmailClient } from "./client";
export const runtime: ConnectorRuntime = {
  key: "gmail",
  versions: {
    1: ({ token, metadata, idempotencyKey, signal }) =>
      executeGmailAction(
        new GmailClient(token, fetch, signal),
        metadata,
        idempotencyKey,
      ),
  },
  options: gmailOptions,
};
