import { afterEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve, sep } from "node:path";

const temporaryRoots: string[] = [];
afterEach(() => {
  for (const directory of temporaryRoots.splice(0)) {
    if (!resolve(directory).startsWith(resolve(tmpdir()) + sep) || !basename(directory).startsWith("flowforge-scaffold-")) {
      throw new Error("Refusing to remove an unexpected test directory");
    }
    rmSync(directory, { recursive: true, force: true });
  }
});
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "flowforge-scaffold-"));
  temporaryRoots.push(root);
  mkdirSync(join(root, "scripts"));
  const script = join(root, "scripts/create-connector.mjs");
  copyFileSync(resolve("scripts/create-connector.mjs"), script);
  return { root, run: (...args: string[]) => execFileSync(process.execPath, [script, ...args], { encoding: "utf8", stdio: "pipe" }) };
}
describe("connector scaffolding", () => {
  it("previews files without writing a service", () => {
    const { root, run } = fixture();
    expect(run("--provider", "acme", "--service", "crm", "--dry-run")).toContain("definition.ts");
    expect(existsSync(join(root, "packages"))).toBe(false);
  });
  it("creates an unregistered, fail-closed service and refuses overwrites", () => {
    const { root, run } = fixture();
    const args = ["--provider", "acme", "--service", "crm", "--name", "Acme CRM"];
    run(...args);
    const destination = join(root, "packages/connectors/src/providers/acme/crm");
    const original = readFileSync(join(destination, "definition.ts"), "utf8");
    expect(original).toContain('key: "acme-crm"');
    expect(readFileSync(join(destination, "execute.ts"), "utf8")).toContain("not implemented yet");
    expect(() => run(...args)).toThrow();
    expect(readFileSync(join(destination, "definition.ts"), "utf8")).toBe(original);
  });
  it("rejects path traversal before creating files", () => {
    const { root, run } = fixture();
    expect(() => run("--provider", "../../outside", "--service", "crm")).toThrow();
    expect(existsSync(join(root, "packages"))).toBe(false);
  });
});
