import type {
  ConnectionOptionsQuery,
  ConnectionOptionsPage,
} from "./shared/options";
export type OAuthActionContext = {
  token: string;
  metadata: Record<string, string>;
  idempotencyKey: string;
  signal?: AbortSignal;
};
export type ConnectorRuntime = {
  key: string;
  versions: Record<number, (context: OAuthActionContext) => Promise<unknown>>;
  options?: (
    token: string,
    query: ConnectionOptionsQuery,
  ) => Promise<ConnectionOptionsPage>;
};
