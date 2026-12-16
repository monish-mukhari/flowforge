import { z } from "zod";
import type { CredentialContext, HostActionContext } from "../../host-types";
import { boundedJson } from "../../builtins/data-values";

type Context = CredentialContext & Pick<HostActionContext, "dataStore">;
type Options = {
  instructions: string;
  input: string;
  memoryKey?: string;
  responseFields?: string;
  tool?: string;
};
function structured(text: string) {
  try {
    return JSON.parse(
      text
        .trim()
        .replace(/^\x60\x60\x60(?:json)?\s*/i, "")
        .replace(/\x60\x60\x60$/, ""),
    ) as unknown;
  } catch {
    throw new Error("The model did not return valid JSON.");
  }
}
function runTool(name: string, input: string) {
  if (name === "count")
    return {
      characters: Array.from(input).length,
      words: input.trim().split(/\s+/).filter(Boolean).length,
    };
  if (name === "sum") {
    const numbers = z
      .array(z.number().finite())
      .max(1000)
      .parse(structured(input));
    const sum = numbers.reduce((sum, n) => sum + n, 0);
    if (!Number.isFinite(sum)) throw new Error("Sum is out of range.");
    return { sum };
  }
  throw new Error("Unsupported Jona tool.");
}
export async function prepareTask(ctx: Context, options: Options) {
  const { parse, runMetadata } = ctx;
  const original = parse(options.input, runMetadata);
  let input = original,
    instructions = options.instructions;
  const fields =
    options.responseFields
      ?.split(",")
      .map((k) => k.trim())
      .filter(Boolean) ?? [];
  const key = options.memoryKey
    ? parse(options.memoryKey, runMetadata)
    : undefined;
  const store = ctx.dataStore;
  if (key) {
    if (!store) throw new Error("Memory requires a saved workflow.");
    const entry = await store({ op: "get", namespace: "jona-memory", key });
    input = boundedJson({ input: original, previous: entry.value });
  }
  if (fields.length)
    instructions +=
      "\nReturn only a JSON object with exactly these keys: " +
      fields.join(", ") +
      ".";
  if (options.tool === "auto")
    instructions +=
      "\nReturn JSON with a tool key set to count, sum or none and a text key with your answer. Count measures input text. Sum adds a JSON number array.";
  return {
    input,
    instructions,
    async complete(text: string) {
      let tool = options.tool;
      let answer = text;
      if (tool === "auto") {
        const decision = z
          .object({ tool: z.enum(["count", "sum", "none"]), text: z.string() })
          .strict()
          .parse(structured(text));
        tool = decision.tool;
        answer = decision.text;
      }
      const output: Record<string, unknown> = { text: answer };
      if (tool && tool !== "none")
        output.tool = { name: tool, ...runTool(tool, original) };
      if (fields.length) {
        const data = z.record(z.unknown()).parse(structured(answer));
        if (
          Object.keys(data).length !== fields.length ||
          fields.some((k) => !Object.hasOwn(data, k))
        )
          throw new Error(
            "The model response does not match the requested fields.",
          );
        output.data = data;
      }
      boundedJson(output);
      if (key && store)
        await store({
          op: "set",
          namespace: "jona-memory",
          key,
          value: answer.slice(0, 4000),
        });
      return output;
    },
  };
}
