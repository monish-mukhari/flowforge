import { versionRegistry } from "./shared/version-registry";
/** Server entry point. Never import this module from browser components. */
import { runtime as gmail } from "./providers/google/gmail/runtime";
import { runtime as sheets } from "./providers/google/sheets/runtime";
import { runtime as slack } from "./providers/slack/runtime";
import { businessRuntimes } from "./providers/business/runtime";
import { workspaceRuntimes } from "./providers/google/workspace/runtime";
import { runtime as drive } from "./providers/google/drive/runtime";
import type { ConnectorRuntime } from "./runtime-types";
import {
  unsupportedResource,
  type ConnectionOptionsQuery,
} from "./shared/options";
export type { ConnectorRuntime, OAuthActionContext } from "./runtime-types";
export {
  connectionOptionsQuery,
  ConnectorOptionsError,
} from "./shared/options";
export function createRuntimeRegistry(runtimes: readonly ConnectorRuntime[]) {
  const registry = versionRegistry(runtimes);
  return {
    get(key: string, version = 1) {
      const result = registry.resolve(key, version);
      return result && { ...result.runtime, execute: result.execute };
    },
    async options(key: string, token: string, query: ConnectionOptionsQuery) {
      const runtime = registry.lookup(key);
      if (!runtime?.options) return unsupportedResource();
      return runtime.options(token, query);
    },
  };
}
export const integrationRuntimes = createRuntimeRegistry([
  gmail,
  sheets,
  slack,
  drive,
  ...workspaceRuntimes,
  ...businessRuntimes,
]);
export const integrationRuntimeFor = integrationRuntimes.get;
export const loadConnectionOptions = integrationRuntimes.options;
