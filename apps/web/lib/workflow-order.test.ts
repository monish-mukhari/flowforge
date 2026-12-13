import { describe, expect, it } from "vitest";
import { insertItem, remapSteps, reorderItem } from "./workflow-order";

describe("workflow ordering", () => {
  it("keeps references attached to their sources across edits", () => {
    const a = { key: 10, metadata: {} as Record<string, string> };
    const b = { key: 11, metadata: {} as Record<string, string> };
    const c = {
      key: 12,
      metadata: {
        values: '["{steps.0.items.1.id}", "{last.text} {steps.0.id}"]',
      },
    };
    expect(remapSteps([a, b, c], [b, a, c])?.[2]?.metadata.values).toBe(
      '["{steps.1.items.1.id}", "{last.text} {steps.1.id}"]',
    );
    expect(remapSteps([a, c], [b, a, c])?.[2]?.metadata.values).toContain(
      "{steps.1.id}",
    );
    expect(remapSteps([a, b, c], [b, c])).toBeNull();
    expect(remapSteps([a, b, c], [c, b, a])).toBeNull();
    expect(remapSteps([a, b, c], [a, c])).toEqual([a, c]);
  });
  it("reorders without mutating the saved sequence", () => {
    const original = ["email", "solana", "email-2"];
    expect(reorderItem(original, 0, 2)).toEqual(["solana", "email-2", "email"]);
    expect(original).toEqual(["email", "solana", "email-2"]);
  });

  it("inserts actions at a selected connector position", () => {
    expect(insertItem(["first", "third"], 1, "second")).toEqual([
      "first",
      "second",
      "third",
    ]);
  });
});
