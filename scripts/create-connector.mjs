import { mkdir, writeFile, access } from "node:fs/promises";
import { resolve, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const value = (flag) => args[args.indexOf(flag) + 1];
const provider = args.includes("--provider") ? value("--provider") : "";
const service = args.includes("--service") ? value("--service") : "";
const valid = /^[a-z][a-z0-9-]*$/;
if (!valid.test(provider) || !valid.test(service)) {
  console.error(
    "Usage: npm run connector:create -- --provider acme --service crm [--name 'Acme CRM'] [--dry-run]",
  );
  process.exit(1);
}
const key = `${provider}-${service}`;
const name = args.includes("--name")
  ? value("--name")
  : `${provider} ${service}`;
if (typeof name !== "string" || !name.trim() || name.length > 100) {
  throw new Error("Provide a non-empty connector name of at most 100 characters.");
}
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const destination = resolve(
  root,
  "packages/connectors/src/providers",
  provider,
  service,
);
const files = {
  "actions.ts": `import type { ActionEvent } from "../../../types";
export const actions: ActionEvent[] = [{ value: "lookup_record", label: "Lookup Record", description: "Look up a record by ID.", fields: [{ key: "recordId", label: "Record ID", required: true }], scopes: [], readOnly: true, effect: "Reads a record." }];
`,
  "definition.ts": `import type { ConnectorDefinition } from "../../../types";
import { eventSchema } from "../../../shared/validation";
import { actions } from "./actions";
export const definition: ConnectorDefinition = { key: ${JSON.stringify(key)}, provider: ${JSON.stringify(provider)}, version: 1, name: ${JSON.stringify(name)}, description: "Look up a record.", image: ${JSON.stringify(key)}, authType: "NONE", fields: [], actions, schema: eventSchema(actions, {}, "", false) };
`,
  "execute.ts": `import type { HostActionRuntime } from "../../../host-types";
export const runtime: HostActionRuntime = { key: ${JSON.stringify(key)}, versions: { 1: async () => {
  // Implement the provider request, validate its response, and return JSON.
  // This scaffold deliberately refuses execution until implemented.
  throw new Error(${JSON.stringify(`${name} is not implemented yet`)});
} } };
`,
  "README.md": `# ${name}\n\nKey: \`${key}\`. Implement and test lookup_record before registration.\n\nSee [the connector guide](../../../../../../docs/connector-development.md) for authentication, option loading, trigger lifecycle, versioning, and registration.\n`,
};
for (const file of Object.keys(files)) {
  try {
    await access(resolve(destination, file));
    throw new Error(
      `Refusing to overwrite ${relative(root, resolve(destination, file))}`,
    );
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
if (args.includes("--dry-run")) {
  console.log(
    Object.keys(files)
      .map((file) => relative(root, resolve(destination, file)))
      .join("\n"),
  );
} else {
  await mkdir(destination, { recursive: true });
  for (const [file, source] of Object.entries(files))
    await writeFile(resolve(destination, file), source, { flag: "wx" });
  console.log(
    `Created ${relative(root, destination)}. Implement and test it, then register its definition in catalog.ts and its runtime in host-runtime.ts. See docs/connector-development.md.`,
  );
}
