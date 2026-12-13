import { describe, expect, it } from "vitest";
import { mappingFields, mappingPreview, insertMapping } from "./data-mapping";
import { parse } from "../../worker/src/parser";

describe("previous step data mapping", () => {
  const sample = {
    customer: { name: "Ada" },
    receivedAt: "2026-12-12",
    empty: "",
    count: 0,
    enabled: false,
    items: [{ id: "abc" }],
  };
  it("offers whole arrays only to list inputs", () => {
    const data = [
      {
        id: "0",
        label: "Sort",
        prefix: "steps.0",
        output: { items: [{ price: 2 }] },
      },
    ];
    expect(mappingFields(data, true)).toContainEqual(
      expect.objectContaining({ path: "steps.0.items", list: true }),
    );
    expect(mappingFields(data).map((f) => f.path)).toEqual([
      "steps.0.items.0.price",
    ]);
  });
  const output = { text: 'Hello "Ada"\nWelcome' };
  const sources = [
    { id: "trigger", label: "1. Webhook", prefix: "", output: sample },
    { id: "action:1", label: "2. Jona", prefix: "steps.0", output },
    { id: "action:2", label: "3. Untested", prefix: "steps.1" },
  ];
  it("keeps later outputs accessible after a large sample and previews last as in step tests", () => {
    const fields = mappingFields([
      {
        id: "trigger",
        label: "Hook",
        prefix: "",
        output: { rows: Array(1200).fill(1) },
      },
      ...sources.slice(1),
    ]);
    expect(fields).toHaveLength(1001);
    expect(mappingPreview("{last.text}", fields).text).toEqual(output.text);
    expect(mappingPreview("{steps.0.text}", fields).text).toEqual(output.text);
  });
  it("generates references that the execution parser can resolve, including arrays, false and zero", () => {
    const fields = mappingFields(sources);
    expect(fields.map((field) => field.path)).toEqual([
      "customer.name",
      "receivedAt",
      "empty",
      "count",
      "enabled",
      "items.0.id",
      "steps.0.text",
    ]);
    for (const field of fields) {
      expect(
        parse(`{${field.path}}`, { ...sample, steps: { 0: output } }),
      ).toBe(String(field.value));
    }
  });
  it("preserves text around the selection when inserting a reference", () => {
    expect(insertMapping("Hi friend!", "customer.name", 3, 9)).toEqual({
      value: "Hi {customer.name}!",
      caret: 18,
    });
    expect(insertMapping("", "steps.0.text", 0).value).toBe("{steps.0.text}");
  });
  it("previews mixed values exactly as execution does without evaluating sample content", () => {
    const text = "Hi {customer.name}: {count}, {enabled}, {steps.0.text}";
    expect(mappingPreview(text, mappingFields(sources))).toEqual({
      text: parse(text, { ...sample, steps: { 0: output } }),
      missing: [],
      mapped: true,
    });
  });
  it("reports stale and missing references without showing an invented value", () => {
    expect(mappingPreview("{steps.1.text}", mappingFields(sources))).toEqual({
      text: "{steps.1.text}",
      missing: ["steps.1.text"],
      mapped: true,
    });
    expect(mappingPreview("Static {}", [])).toEqual({
      text: "Static {}",
      missing: [],
      mapped: false,
    });
  });
  it("does not offer unsupported paths, nulls, objects or reserved trigger roots", () => {
    expect(
      mappingFields([
        {
          id: "trigger",
          label: "Trigger",
          prefix: "",
          output: {
            "has.dot": "x",
            "has space": "x",
            nil: null,
            object: {},
            steps: { text: "overwritten" },
            last: { text: "overwritten" },
            good_key: true,
          },
        },
      ]).map((field) => field.path),
    ).toEqual(["good_key"]);
  });
});
