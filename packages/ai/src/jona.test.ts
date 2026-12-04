import { describe, expect, it } from "vitest";
import { aiActionSchema, jonaCredits } from "./contract";

const prompt = { instructions: "Summarise", input: "hello" };
describe("Jona tier and billing contract", () => {
  it("defaults to managed Standard Auto without a provider or key", () => {
    expect(aiActionSchema.parse(prompt)).toMatchObject({
      tier: "standard",
      provider: "gemini",
      model: "gemini-3.1-flash-lite",
    });
  });
  it("resolves each managed Auto tier to an appropriate model", () => {
    expect(
      aiActionSchema.parse({ ...prompt, tier: "prime", model: "auto" }),
    ).toMatchObject({ tier: "prime", model: "gemini-3.8-flash" });
    expect(aiActionSchema.parse({ ...prompt, tier: "pro" })).toMatchObject({
      tier: "pro",
      model: "gemini-3.1-pro-preview",
    });
  });
  it("rejects cheap-tier overrides of expensive models", () => {
    expect(
      aiActionSchema.safeParse({
        ...prompt,
        tier: "standard",
        model: "gpt-5.4",
      }).success,
    ).toBe(false);
    expect(aiActionSchema.parse({ ...prompt, model: "gpt-5.4" }).tier).toBe(
      "pro",
    );
  });
  it("requires an encrypted key reference in BYOK mode and rejects raw secrets", () => {
    expect(aiActionSchema.safeParse({ ...prompt, tier: "byok" }).success).toBe(
      false,
    );
    expect(
      aiActionSchema.safeParse({ ...prompt, apiKey: "secret-not-allowed" })
        .success,
    ).toBe(false);
    const configuration = aiActionSchema.parse({
      ...prompt,
      tier: "byok",
      provider: "openai",
      connectionId: crypto.randomUUID(),
      model: "gpt-5.4",
    });
    expect(configuration.tier).toBe("byok");
    expect(jonaCredits(configuration.tier)).toBe(1);
  });
  it("uses the approved 1/3/5/1 rate schedule", () => {
    expect([
      jonaCredits("standard"),
      jonaCredits("prime"),
      jonaCredits("pro"),
      jonaCredits("byok"),
    ]).toEqual([1, 3, 5, 1]);
  });
});
