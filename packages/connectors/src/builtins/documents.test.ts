import { expect, it } from "vitest";
import { processDocument } from "./documents";

it("extracts text without executable content", () => {
  expect(
    processDocument(
      "html",
      "<section>Hello &amp; <b>welcome</b><script>ignored</script><style>hidden</style></section>",
    ),
  ).toEqual({ text: "Hello & welcome" });
});
it("preserves XML identifiers and rejects DTDs and invalid documents", () => {
  expect(processDocument("xml", "<id>0007</id>")).toEqual({
    data: { id: "0007" },
  });
  for (const text of ["<broken>", "<!DOCTYPE id><id/>"])
    expect(() => processDocument("xml", text)).toThrow();
});
it("limits pattern results and rejects unsupported syntax", async () => {
  expect(await processDocument("match", "a1 a2", "a[0-9]")).toEqual({
    items: ["a1", "a2"],
    count: 2,
  });
  await expect(processDocument("match", "x".repeat(1001), "x")).rejects.toThrow(
    "1,000",
  );
  await expect(processDocument("match", "a", "[")).rejects.toThrow("RE2");
});
it("handles UTF-8 without silently replacing invalid bytes", () => {
  expect(processDocument("decode", "w6k=")).toEqual({ text: "\u00e9" });
  expect(() => processDocument("decode", "/w==")).toThrow();
  expect(() => processDocument("decode", "<>")).toThrow();
});
it("generates a PDF with bounded pagination", async () => {
  expect(await processDocument("pdf", "a line")).toMatchObject({
    base64: expect.stringMatching(/^JVBER/),
    mimeType: "application/pdf",
  });
  await expect(processDocument("pdf", "line\n".repeat(251))).rejects.toThrow(
    "five pages",
  );
});
