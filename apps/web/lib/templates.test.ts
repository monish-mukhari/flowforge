import { describe, expect, it } from "vitest";
import { builderMetadata } from "./templates";

describe("template configuration in the builder", () => {
  it("preserves nested settings and template mappings instead of stringifying objects as [object Object]", () => {
    const metadata = builderMetadata({
      event: "send_email",
      subject: "Hi {customer.name}",
      nested: { fields: ["a", "b"] },
      enabled: false,
      limit: 10,
    });
    expect(metadata.subject).toBe("Hi {customer.name}");
    expect(JSON.parse(metadata.nested!)).toEqual({ fields: ["a", "b"] });
    expect(metadata.enabled).toBe("false");
    expect(metadata.limit).toBe("10");
  });
});
