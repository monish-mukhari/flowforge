import { describe, it, expect, vi } from "vitest";
vi.mock("@repo/db/data-store", () => ({
  executeDataStore: vi.fn().mockResolvedValue({ value: 1 }),
}));
import { executeConnectorAction } from "./connector-executors";
import {
  actionConfigurationErrors,
  actionConnectorDefinitions,
} from "@repo/connectors/catalog";

const records = [
  { price: 8, id: "a" },
  { price: 3, id: "b" },
  { price: 12, id: "a" },
];
function run(
  actionType: string,
  event: string,
  fields: Record<string, string> = {},
  runMetadata: Record<string, unknown> = {},
) {
  return executeConnectorAction({
    actionType,
    connectorVersion: 1,
    actionMetadata: { event, ...fields },
    runMetadata,
    userId: 1,
    workflowId: "fixture-workflow",
    idempotencyKey: "fixture",
  });
}
describe("built-in workflow tools", () => {
  it("passes mapped arrays through a chain while preserving records", async () => {
    const sorted = await run(
      "sort",
      "descending",
      { items: "{orders}", column: "price" },
      { orders: records },
    );
    const steps = [sorted];
    const unique = await run(
      "remove-duplicates",
      "unique",
      { items: "{steps.0.items}", column: "id" },
      { steps },
    );
    expect(unique).toEqual({ count: 2, items: [records[2], records[1]] });
    const filtered = await run(
      "filter-list",
      "above",
      { items: "{last.items}", column: "price", target: "5" },
      { last: unique },
    );
    expect(filtered).toEqual({ count: 1, items: [records[2]] });
    expect(
      await run(
        "summarize",
        "average",
        { items: "{last.items}", column: "price" },
        { last: unique },
      ),
    ).toEqual({ count: 2, result: 7.5 });
    expect(
      await run(
        "limit",
        "last",
        { items: "{orders}", limit: "2" },
        { orders: records },
      ),
    ).toEqual({ items: records.slice(1), count: 2 });
    expect(
      await run(
        "aggregate",
        "collect",
        { items: "{orders}", column: "price" },
        { orders: records },
      ),
    ).toEqual({ items: [8, 3, 12], count: 3 });
    expect(
      await run("compare-lists", "common", { items: "a\nb\nb", other: "b\nc" }),
    ).toEqual({ items: ["b"], count: 1 });
  });
  it("resolves scalar templates once and preserves value types", async () => {
    const result = await run(
      "edit-fields",
      "number",
      { name: "total", value: "{n}" },
      { n: "0" },
    );
    expect(result).toEqual({ total: 0 });
    expect(
      await run(
        "math",
        "add",
        { left: "{last.total}", right: "-2.5" },
        { last: result },
      ),
    ).toEqual({ result: -2.5 });
    expect(
      await run(
        "text-tools",
        "replace",
        { text: "{message}", find: "x", replacement: "$&" },
        { message: "x {other} x" },
      ),
    ).toEqual({ text: "$& {other} $&" });
    expect(
      await run("date-time", "days", { date: "2024-02-28", amount: "1" }),
    ).toMatchObject({ date: "2024-02-29" });
    expect(await run("crypto", "sha256", { text: "abc" })).toEqual({
      hash: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    });
  });
  it("validates both before and after mapping", async () => {
    expect(
      actionConfigurationErrors("date-time", {
        event: "format",
        date: "2025-02-29",
      }),
    ).not.toEqual([]);
    expect(
      actionConfigurationErrors("math", {
        event: "divide",
        left: "10",
        right: "{amount}",
      }),
    ).toEqual([]);
    await expect(
      run("math", "divide", { left: "10", right: "{amount}" }, { amount: 0 }),
    ).rejects.toThrow("zero");
    await expect(
      run(
        "sort",
        "ascending",
        { items: "{records}", column: "missing" },
        { records },
      ),
    ).rejects.toThrow("Missing field");
    await expect(
      run(
        "limit",
        "first",
        { items: "{records}", limit: "1" },
        { records: Array(1001).fill(1) },
      ),
    ).rejects.toThrow("1,000");
  });
  for (const tool of actionConnectorDefinitions.filter(
    (d) => d.provider === "builtin",
  )) {
    for (const event of tool.actions!) {
      it(tool.name + " / " + event.label, async () => {
        const samples: Record<string, string> = {
          namespace: "fixture",
          key: "key",
          input:
            tool.key === "csv-tools"
              ? event.value === "parse"
                ? "a\n1"
                : '[{"a":1}]'
              : '{"a":1}',
          date: "2026-12-12",
          end: "2026-12-13",
          amount: "2",
          text: "abc",
          find: "a",
          name: "example",
          value: event.value === "boolean" ? "true" : "2",
          items: event.value === "collect" ? '[{"id":1}]' : "2\n1",
          column: "id",
          other: "2",
          limit: "1",
          target: "2",
          left: "5",
          right: "2",
        };
        const fields = Object.fromEntries(
          event.fields
            .filter((f) => f.required)
            .map((f) => [f.key, samples[f.key]!]),
        );
        expect(
          actionConfigurationErrors(tool.key, {
            event: event.value,
            ...fields,
          }),
        ).toEqual([]);
        expect(await run(tool.key, event.value, fields)).toBeTruthy();
      });
    }
  }
});
