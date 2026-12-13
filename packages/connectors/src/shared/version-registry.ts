type Versioned = { key: string; versions: Record<number, unknown> };

/** Both host and OAuth adapters must honor the version pinned in a run. */
export function versionRegistry<R extends Versioned>(entries: readonly R[]) {
  const runtimes = new Map<string, R>();
  for (const runtime of entries) {
    if (runtimes.has(runtime.key))
      throw new Error(`Duplicate connector runtime: ${runtime.key}`);
    const versions = Object.entries(runtime.versions);
    if (!versions.length)
      throw new Error(`No executable versions for ${runtime.key}`);
    for (const [key, execute] of versions) {
      const version = Number(key);
      if (
        !Number.isSafeInteger(version) ||
        version < 1 ||
        String(version) !== key ||
        typeof execute !== "function"
      )
        throw new Error(`Invalid ${runtime.key} connector version: ${key}`);
    }
    runtimes.set(runtime.key, runtime);
  }
  return {
    lookup: (key: string) => runtimes.get(key),
    resolve(key: string, version: number) {
      const runtime = runtimes.get(key);
      if (!runtime) return undefined;
      const execute: R["versions"][number] = runtime.versions[version];
      if (
        !Number.isSafeInteger(version) ||
        !Object.hasOwn(runtime.versions, version)
      )
        throw new Error(`Unsupported ${key} connector version: ${version}`);
      return { runtime, execute };
    },
  };
}
