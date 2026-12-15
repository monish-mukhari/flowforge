import { describe, expect, it, vi } from "vitest";
import { hostActionRuntimeFor } from "../host-runtime";
import { actionConfigurationErrors } from "../catalog";
import type { HostActionContext } from "../host-types";
import { parse } from "../../../../apps/worker/src/parser";

function context(
  metadata: Record<string, unknown>,
  runMetadata: Record<string, unknown> = {},
): HostActionContext {
  return {
    actionMetadata: metadata,
    runMetadata,
    idempotencyKey: "fixture",
    parse,
    connectionCredentials: vi.fn(),
    sendEmail: vi.fn(),
    solanaWallet: vi.fn(),
    sendSol: vi.fn(),
    dataStore: vi.fn().mockResolvedValue({ value: 1 }),
  };
}
const run = (app: string, event: string, input: string, data = {}) =>
  hostActionRuntimeFor(app, 1)!(context({ event, input }, data));

describe("JSON and CSV mapped actions", () => {
  it("accepts an empty JSON string as a value", async () => {
    expect(await run("json-tools", "parse", '""')).toEqual({ value: "" });
    expect(
      await run("json-tools", "stringify", "{value}", { value: "" }),
    ).toEqual({ text: '""' });
  });
  it("preserves a final CSV record whose only cell is empty", async () => {
    const result = (await run("csv-tools", "stringify", '[{"a":""}]')) as {
      text: string;
    };
    expect(
      await run("csv-tools", "parse", "{csv}", { csv: result.text }),
    ).toEqual({ items: [{ a: "" }], count: 1 });
  });
  it("parses JSON text and preserves nested values, null, zero and false", async () => {
    expect(
      await run(
        "json-tools",
        "parse",
        '{"items":[0,false,null],"name":"{name}"}',
        { name: 'Ada "L"' },
      ),
    ).toEqual({ value: { items: [0, false, null], name: 'Ada "L"' } });
    expect(
      await run("json-tools", "parse", "{payload}", { payload: '{"ok":true}' }),
    ).toEqual({ value: { ok: true } });
    expect(
      await run("json-tools", "stringify", "{payload}", { payload: "hello" }),
    ).toEqual({ text: '"hello"' });
    expect(
      await run("json-tools", "stringify", "{steps.0.value}", {
        steps: [{ value: [1, false] }],
      }),
    ).toEqual({ text: "[1,false]" });
  });
  it("handles CSV commas, escaped quotes, CRLF, Unicode, BOM and embedded newlines", async () => {
    const records = [
      { name: 'Ada, "L"', note: "line1\nline2" },
      { name: "नमस्ते", note: "" },
    ];
    const csv = (await run("csv-tools", "stringify", "{records}", {
      records,
    })) as { text: string };
    expect(
      await run("csv-tools", "parse", "{csv}", {
        csv: "\uFEFF" + csv.text + "\r\n",
      }),
    ).toEqual({ items: records, count: 2 });
  });
  it.each([
    "a,a\n1,2",
    "a,b\n1",
    'a\n"unterminated',
    'a\n"ok"bad',
    "__proto__\nx",
  ])("rejects malformed CSV %s", async (csv) => {
    await expect(run("csv-tools", "parse", "{csv}", { csv })).rejects.toThrow();
  });
  it("rejects oversized mapped outputs, missing fields and nested CSV cells", async () => {
    await expect(
      run("json-tools", "parse", "{input}", { input: "x".repeat(64001) }),
    ).rejects.toThrow();
    await expect(run("json-tools", "stringify", "{missing}")).rejects.toThrow(
      "Missing field",
    );
    await expect(
      run("csv-tools", "stringify", '[{"a":{"b":1}}]'),
    ).rejects.toThrow("CSV cells");
    await expect(
      run("csv-tools", "parse", "a\n" + "v\n".repeat(1001)),
    ).rejects.toThrow("1,000");
  });
});
describe("Data Store connector boundary", () => {
  it.each(["get", "delete", "increment", "set"])(
    "renders %s and passes only the storage command",
    async (event) => {
      const ctx = context(
        {
          event,
          namespace: "customers",
          key: "{email}",
          ...(event === "increment" ? { amount: "1" } : {}),
          ...(event === "set" ? { value: "{record}" } : {}),
        },
        { email: "ada@example.invalid", record: { active: false } },
      );
      await hostActionRuntimeFor("data-store", 1)!(ctx);
      expect(ctx.dataStore).toHaveBeenCalledWith({
        op: event,
        namespace: "customers",
        key: "ada@example.invalid",
        ...(event === "increment" ? { amount: 1 } : {}),
        ...(event === "set" ? { value: { active: false } } : {}),
      });
    },
  );
  it("rejects owner overrides and invalid mapped amounts before touching storage", async () => {
    expect(
      actionConfigurationErrors("data-store", {
        event: "get",
        namespace: "a",
        key: "b",
        userId: "7",
      }),
    ).not.toEqual([]);
    const ctx = context(
      { event: "increment", namespace: "a", key: "b", amount: "{amount}" },
      { amount: "NaN" },
    );
    await expect(hostActionRuntimeFor("data-store", 1)!(ctx)).rejects.toThrow(
      "finite",
    );
    expect(ctx.dataStore).not.toHaveBeenCalled();
  });
});
