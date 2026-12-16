import { evaluateExpression } from "./sandbox";
import { expect, it } from "vitest";
it("uses JSON data without exposing host APIs", async () => {
  expect(
    await evaluateExpression("[input.n*2,typeof process,typeof fetch]", {
      n: 3,
    }),
  ).toEqual({ value: [6, "undefined", "undefined"] });
  await expect(
    evaluateExpression("(()=>{while(true){}})()", {}),
  ).rejects.toThrow("execution limits");
});
