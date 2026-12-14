import { describe, expect, it } from "vitest";
import { build } from "esbuild";
import { resolve } from "node:path";
import { z } from "zod";
import {
  connectorDefinitions,
  createDefinitionRegistry,
  connectorDefinition,
  actionConfigurationErrors,
} from "./catalog";
import { createRuntimeRegistry, integrationRuntimeFor } from "./runtime";
import { createHostActionRegistry, hostActionRuntimeFor } from "./host-runtime";
import { connectionOptionsQuery } from "./shared/options";
import { triggerConfig } from "./triggers";
import { oauthService } from "./credentials";
import { ACTION_CATALOG as oldCatalog } from "../../workflow/src/action-events";
import { ACTION_CATALOG } from "./catalog";
import type { ConnectorDefinition } from "./types";

const sample: ConnectorDefinition = {
  key: "acme-crm",
  provider: "acme",
  name: "Acme CRM",
  version: 1,
  description: "Example service",
  image: "acme-crm",
  authType: "NONE",
  fields: [],
  schema: z.record(z.string(), z.unknown()),
};

describe("connector registration and compatibility", () => {
  it("registers a new provider without adding engine branches", async () => {
    const definitions = createDefinitionRegistry([sample]);
    const runtime = createRuntimeRegistry([
      {
        key: sample.key,
        versions: { 1: async ({ metadata }) => ({ id: metadata.recordId }) },
        options: async () => ({
          options: [{ value: "1", label: "One" }],
          nextCursor: null,
        }),
      },
    ]);
    expect(definitions.get(sample.key)?.provider).toBe("acme");
    expect(
      await runtime.get(sample.key)!.execute({
        token: "fixture",
        metadata: { recordId: "42" },
        idempotencyKey: "test",
      }),
    ).toEqual({ id: "42" });
    const query = connectionOptionsQuery.parse({ resource: "records" });
    expect(await runtime.options(sample.key, "fixture", query)).toMatchObject({
      options: [{ value: "1", label: "One" }],
    });
  });
  it("resolves the saved version rather than silently using the latest", async () => {
    const runtime = createRuntimeRegistry([
      {
        key: "example",
        versions: { 1: async () => "old", 2: async () => "new" },
      },
    ]);
    const context = { token: "fixture", metadata: {}, idempotencyKey: "test" };
    expect(await runtime.get("example", 1)!.execute(context)).toBe("old");
    expect(await runtime.get("example", 2)!.execute(context)).toBe("new");
    expect(() => runtime.get("example", 3)).toThrow(
      "Unsupported example connector version: 3",
    );
  });
  it("applies version lookup to host adapters too", () => {
    const first = async () => ({ version: 1 }),
      second = async () => ({ version: 2 });
    const registry = createHostActionRegistry([
      { key: "local", versions: { 1: first, 2: second } },
    ]);
    expect(registry.get("local", 1)).toBe(first);
    expect(registry.get("local", 2)).toBe(second);
    expect(() => registry.get("local", 3)).toThrow(
      "Unsupported local connector version: 3",
    );
  });
  it("rejects duplicate service IDs, event IDs, and invalid versions", () => {
    expect(() => createDefinitionRegistry([sample, sample])).toThrow(
      "Duplicate connector definition",
    );
    expect(() => createDefinitionRegistry([{ ...sample, version: 0 }])).toThrow(
      "Invalid connector version",
    );
    const event = {
      value: "read",
      label: "Read",
      description: "Read",
      fields: [],
      scopes: [],
      effect: "Reads",
    };
    expect(() =>
      createDefinitionRegistry([{ ...sample, actions: [event, event] }]),
    ).toThrow("Duplicate event");
    expect(() => createRuntimeRegistry([{ key: "x", versions: {} }])).toThrow(
      "No executable versions",
    );
    expect(() =>
      createHostActionRegistry([{ key: "x", versions: {} }]),
    ).toThrow("No executable versions");
  });
  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid runtime version %s in both registries",
    (version) => {
      const entry = {
        key: "example",
        versions: { [version]: async () => ({}) },
      };
      expect(() => createRuntimeRegistry([entry])).toThrow(
        "Invalid example connector version",
      );
      expect(() => createHostActionRegistry([entry])).toThrow(
        "Invalid example connector version",
      );
    },
  );
  it("has exactly one runtime for every discoverable executable integration", () => {
    for (const definition of connectorDefinitions.filter(
      (item) => !item.internal && !item.triggerOnly,
    )) {
      const oauth = integrationRuntimeFor(definition.key, definition.version);
      const host = hostActionRuntimeFor(definition.key, definition.version);
      expect([oauth, host].filter(Boolean), definition.key).toHaveLength(1);
      // Authentication and execution are separate: token adapters also accept
      // OAuth credentials resolved and refreshed by the host.
      if (oauth) expect(definition.authType, definition.key).toBe("OAUTH2");
      if (definition.authType === "OAUTH2") {
        expect(definition.oauthProvider, definition.key).toBeTruthy();
        expect(
          oauthService(definition.oauthProvider!),
          definition.key,
        ).toBeTruthy();
      }
    }
  });
  it("keeps old catalog imports and saved event IDs compatible", () => {
    expect(oldCatalog).toBe(ACTION_CATALOG);
    expect(connectorDefinition("ai")?.name).toBe("Jona");
    expect(connectorDefinition("google-sheets")?.defaultActionEvent).toBe(
      "append_row",
    );
    expect(connectorDefinition("slack")?.defaultActionEvent).toBe(
      "send_message",
    );
    expect(triggerConfig("webhook", {})).toEqual({
      event: "catch_hook",
      childKey: "",
    });
    expect(triggerConfig("schedule", {})).toEqual({ intervalSeconds: 60 });
    expect(
      actionConfigurationErrors("gmail", { event: "create_draft_reply" }),
    ).toContain("Choose a connected account.");
  });
  it("keeps Gmail write grants separate while sharing Google OAuth endpoints", () => {
    const gmail = oauthService("gmail")!,
      sheets = oauthService("google-sheets")!;
    expect(gmail.tokenUrl).toBe(sheets.tokenUrl);
    expect(gmail.scopes([], [])).toContain(
      "https://www.googleapis.com/auth/gmail.readonly",
    );
    expect(
      gmail.scopes(["https://www.googleapis.com/auth/gmail.modify"], []),
    ).toContain("https://www.googleapis.com/auth/gmail.modify");
    expect(sheets.scopes([], [])).toContain(
      "https://www.googleapis.com/auth/drive.metadata.readonly",
    );
  });
  it("bundles catalog and trigger definitions for browsers without server code", async () => {
    const bundle = await build({
      entryPoints: [
        resolve("packages/connectors/src/catalog.ts"),
        resolve("packages/connectors/src/triggers.ts"),
      ],
      outdir: "unused",
      platform: "browser",
      bundle: true,
      write: false,
      metafile: true,
      logLevel: "silent",
    });
    const inputs = Object.keys(bundle.metafile!.inputs).join("\n");
    expect(inputs).not.toMatch(
      /providers\/(?:.+\/)?(?:execute|client|runtime)\.ts|shared\/http-client|prisma|connection-crypto/,
    );
    expect(bundle.outputFiles.length).toBe(2);
  });
});
