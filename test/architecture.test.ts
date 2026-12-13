import { readFileSync, readdirSync, existsSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, relative, resolve } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

// Inspect source without loading entry points that start servers or read secrets.
const workspaces = ["apps", "packages"].flatMap((group) =>
  readdirSync(group).flatMap((folder) => {
    const root = resolve(group, folder);
    const manifest = resolve(root, "package.json");
    if (!existsSync(manifest)) return [];
    const {
      name,
      dependencies = {},
      devDependencies = {},
    } = JSON.parse(readFileSync(manifest, "utf8"));
    return [{ group, root, name: String(name), dependencies, devDependencies }];
  }),
);

it("keeps workspace dependencies acyclic and applications independent", () => {
  const byName = new Map(workspaces.map((w) => [w.name, w]));
  const visited = new Set<string>();
  function visit(name: string, path: string[]) {
    const current = byName.get(name);
    if (!current || visited.has(name)) return;
    if (path.includes(name)) throw new Error([...path, name].join(" -> "));
    for (const dep of Object.keys(current.dependencies)) {
      if (byName.get(dep)?.group === "apps")
        throw new Error(name + " imports application " + dep);
      visit(dep, [...path, name]);
    }
    visited.add(name);
  }
  for (const w of workspaces) visit(w.name, []);
});

it("uses declared dependencies and package entry points in production TypeScript", () => {
  const errors: string[] = [];
  for (const workspace of workspaces) {
    const files = ts.sys.readDirectory(
      workspace.root,
      [".ts", ".tsx"],
      [
        "node_modules",
        "dist",
        ".next",
        "**/*.test.*",
        "**/*.spec.*",
        "**/vitest.config.ts",
        "**/*.d.ts",
        "test",
        "tests",
        "coverage",
      ],
    );
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      for (const { fileName: specifier } of ts.preProcessFile(
        source,
        true,
        true,
      ).importedFiles) {
        const report = (reason: string) =>
          errors.push(
            relative(".", file) + " imports " + specifier + " (" + reason + ")",
          );
        if (specifier.startsWith(".")) {
          const target = relative(
            workspace.root,
            resolve(dirname(file), specifier),
          );
          if (/^\.\.(?:[\\/]|$)/.test(target)) report("use a workspace export");
          continue;
        }
        if (isBuiltin(specifier)) continue;
        const name = specifier
          .split("/")
          .slice(0, specifier.startsWith("@") ? 2 : 1)
          .join("/");
        if (
          name !== workspace.name &&
          !Object.hasOwn(workspace.dependencies, name) &&
          !Object.hasOwn(workspace.devDependencies, name)
        )
          report("declare the dependency in " + workspace.name);
        if (
          [
            "@repo/connectors",
            "@repo/workflow",
            "@repo/ai",
            "@repo/ui",
          ].includes(workspace.name) &&
          ["@repo/db", "@prisma/client"].includes(name)
        )
          report("pass a storage capability from the application");
      }
    }
  }
  expect(errors).toEqual([]);
});
