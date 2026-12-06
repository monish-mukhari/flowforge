import {
  loadConnectionOptions,
  ConnectorOptionsError,
  connectionOptionsQuery,
} from "@repo/connectors/runtime";
import type { ConnectionOptionsQuery } from "@repo/connectors/shared/options";
import { HttpError } from "./errors";
export { connectionOptionsQuery };
export async function connectionOptions(
  provider: string,
  token: string,
  query: ConnectionOptionsQuery,
) {
  try {
    return await loadConnectionOptions(provider, token, query);
  } catch (error) {
    if (error instanceof ConnectorOptionsError)
      throw new HttpError(error.status, error.code, error.message);
    throw error;
  }
}
