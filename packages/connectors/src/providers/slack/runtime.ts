import type { ConnectorRuntime } from "../../runtime-types";
import { executeSlackAction } from "./execute";
import { slackOptions } from "./options";
import { ProviderApi } from "../../shared/http-client";
export const runtime: ConnectorRuntime = {
  key: "slack",
  versions: {
    1: ({ token, metadata, idempotencyKey, signal }) =>
      executeSlackAction(
        new ProviderApi("slack", token, signal),
        metadata,
        idempotencyKey,
      ),
  },
  options: slackOptions,
};
