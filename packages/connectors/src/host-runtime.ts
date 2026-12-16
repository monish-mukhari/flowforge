import { flowRuntime } from "./builtins/flow-execute";
import { versionRegistry } from "./shared/version-registry";
/** Server-only adapters for integrations which use host-owned resources. */
import { runtime as jona } from "./providers/jona/execute";
import { toolRuntimes } from "./builtins/execute";
import { dataToolRuntimes } from "./builtins/data-execute";
import { dataStoreRuntime } from "./builtins/data-store-execute";
import { tokenRuntimes } from "./token-runtimes";
import { runtime as smtp } from "./providers/smtp/execute";
import { runtime as http } from "./providers/http/execute";
import { runtime as solana } from "./providers/solana/execute";
import type { HostActionRuntime } from "./host-types";
export type { HostActionContext } from "./host-types";
export function createHostActionRegistry(
  entries: readonly HostActionRuntime[],
) {
  const registry = versionRegistry(entries);
  return {
    get(key: string, version: number) {
      return registry.resolve(key, version)?.execute;
    },
  };
}
export const hostActionRuntimes = createHostActionRegistry([
  jona,
  smtp,
  http,
  solana,
  flowRuntime,
  ...toolRuntimes,
  ...dataToolRuntimes,
  dataStoreRuntime,
  ...tokenRuntimes,
]);
export const hostActionRuntimeFor = hostActionRuntimes.get;
