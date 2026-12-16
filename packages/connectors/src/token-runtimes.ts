import type { TokenApp } from "./token-connections";
import type { HostActionRuntime } from "./host-types";
import { runtime as github } from "./providers/github/execute";
import { runtime as linear } from "./providers/linear/execute";
import { runtime as todoist } from "./providers/todoist/execute";
import { runtime as telegram } from "./providers/telegram/execute";
import { runtime as discord } from "./providers/discord/execute";
import { runtime as notion } from "./providers/notion/execute";
import { intelligenceRuntimes } from "./providers/intelligence/execute";
import { databaseRuntimes } from "./providers/database/execute";
const runtimes = {
  ...databaseRuntimes,
  ...intelligenceRuntimes,
  github,
  linear,
  todoist,
  telegram,
  discord,
  notion,
} satisfies {
  [K in TokenApp]: HostActionRuntime & {
    key: K;
    test: (token: string) => Promise<unknown>;
  };
};
export const tokenRuntimes = Object.values(runtimes);
export function testTokenConnection(app: TokenApp, token: string) {
  return runtimes[app].test(token);
}

// Bind static credentials to the server selected at connection time. A later
// deployment must never forward them to a replacement database or cluster.
function configuredEndpoint(key: string) {
  switch (key) {
    case "postgresql":
      return process.env.POSTGRES_CONNECTOR_HOST ?? "";
    case "mysql":
      return process.env.MYSQL_CONNECTOR_HOST ?? "";
    case "qdrant":
      return process.env.QDRANT_CLOUD_URL ?? "";
    default:
      return undefined;
  }
}

export function bindEndpoint(
  key: string,
  credentials: Record<string, unknown>,
) {
  const endpoint = configuredEndpoint(key);
  if (endpoint === undefined) return credentials;
  if (!endpoint) throw new Error("Configure the connection endpoint first.");
  return { ...credentials, endpoint };
}

export function verifyEndpoint(
  key: string,
  credentials: Record<string, unknown>,
) {
  const endpoint = configuredEndpoint(key);
  if (
    endpoint !== undefined &&
    (!endpoint || credentials.endpoint !== endpoint)
  )
    throw new Error("The configured endpoint changed. Reconnect this account.");
}
