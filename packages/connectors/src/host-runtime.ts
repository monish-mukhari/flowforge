/** Server-only adapters for integrations which use host-owned resources. */
import { runtime as jona } from "./providers/jona/execute";
import { runtime as smtp } from "./providers/smtp/execute";
import { runtime as http } from "./providers/http/execute";
import { runtime as solana } from "./providers/solana/execute";
import type { HostActionRuntime } from "./host-types";
export type { HostActionContext } from "./host-types";
export function createHostActionRegistry(
  entries: readonly HostActionRuntime[],
) {
  const runtimes = new Map<string, HostActionRuntime>();
  for (const runtime of entries) {
    if (runtimes.has(runtime.key))
      throw new Error(`Duplicate connector runtime: ${runtime.key}`);
    if (!Object.keys(runtime.versions).length)
      throw new Error(`No executable versions for ${runtime.key}`);
    runtimes.set(runtime.key, runtime);
  }
  return {
    get(key: string, version: number) {
      const runtime = runtimes.get(key);
      if (!runtime) return undefined;
      const execute = runtime.versions[version];
      if (!execute)
        throw new Error(`Unsupported ${key} connector version: ${version}`);
      return execute;
    },
  };
}
export const hostActionRuntimes = createHostActionRegistry([
  jona,
  smtp,
  http,
  solana,
]);
export const hostActionRuntimeFor = hostActionRuntimes.get;
