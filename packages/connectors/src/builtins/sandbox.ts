import {
  newQuickJSWASMModuleFromVariant,
  shouldInterruptAfterDeadline,
} from "quickjs-emscripten";
import variant from "@jitl/quickjs-singlefile-cjs-release-sync";
import { boundedJson } from "./data-values";

// Each expression gets its own WASM runtime. No host callbacks or module loader.
export async function evaluateExpression(expression: string, input: unknown) {
  if (expression.length > 4096)
    throw new Error("Use an expression up to 4,096 characters.");
  const source = JSON.stringify(boundedJson(input));
  const engine = await newQuickJSWASMModuleFromVariant(variant);
  try {
    const result = engine.evalCode(
      '"use strict";const input=JSON.parse(' +
        source +
        ");JSON.stringify((" +
        expression +
        "\n))",
      {
        memoryLimitBytes: 8 * 1024 * 1024,
        maxStackSizeBytes: 256 * 1024,
        shouldInterrupt: shouldInterruptAfterDeadline(Date.now() + 100),
      },
    );
    if (typeof result !== "string" || result.length > 64000) throw new Error();
    return { value: JSON.parse(result) as unknown };
  } catch {
    throw new Error(
      "Expression failed or exceeded the execution limits. Return a JSON value.",
    );
  }
}
