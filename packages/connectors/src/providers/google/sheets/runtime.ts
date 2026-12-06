import type { ConnectorRuntime } from "../../../runtime-types";
import { executeSheetsAction } from "./execute";
import { sheetsOptions } from "./options";
import { ProviderApi } from "../../../shared/http-client";
export const runtime: ConnectorRuntime = {
  key: "google-sheets",
  versions: {
    1: ({ token, metadata, idempotencyKey, signal }) =>
      executeSheetsAction(
        new ProviderApi("google-sheets", token, signal),
        metadata,
        idempotencyKey,
      ),
  },
  options: sheetsOptions,
};
