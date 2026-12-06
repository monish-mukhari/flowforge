/** Server entry point. Never import this module from browser components. */
import { runtime as gmail } from "./providers/google/gmail/runtime";
import { runtime as sheets } from "./providers/google/sheets/runtime";
import { runtime as slack } from "./providers/slack/runtime";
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
  const map = new Map<string, ConnectorRuntime>();
  for (const runtime of runtimes) {
    if (map.has(runtime.key))
      throw new Error(`Duplicate connector runtime: ${runtime.key}`);
    if (!Object.keys(runtime.versions).length)
      throw new Error(`No executable versions for ${runtime.key}`);
    map.set(runtime.key, runtime);
  }
  return {
    get(key: string, version = 1) {
      const runtime = map.get(key);
      if (!runtime) return undefined;
      const execute = runtime.versions[version];
      if (!execute)
        throw new Error(`Unsupported ${key} connector version: ${version}`);
      return { ...runtime, execute };
    },
    async options(key: string, token: string, query: ConnectionOptionsQuery) {
      const runtime = map.get(key);
      if (!runtime?.options) return unsupportedResource();
      return runtime.options(token, query);
    },
  };
}
export const integrationRuntimes = createRuntimeRegistry([
  gmail,
  sheets,
  slack,
]);
export const integrationRuntimeFor = integrationRuntimes.get;
export const loadConnectionOptions = integrationRuntimes.options;
