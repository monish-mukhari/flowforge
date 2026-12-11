import { describe, expect, it } from "vitest";
import { jonaText } from "./jona";

describe("Jona plain text", () => {
  it("decodes encoded spaces and common entities in model replies", () => {
    expect(jonaText("Name&#x20;&amp;&#32;email&nbsp;summary")).toBe(
      "Name & email summary",
    );
    expect(jonaText("&#x1F600; &#39;hello&#39;")).toBe("😀 'hello'");
  });
  it("leaves invalid code points intact", () => {
    expect(jonaText("&#x110000; &#xD800;")).toBe("&#x110000; &#xD800;");
  });
});
