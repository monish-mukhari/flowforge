import type { ActionContext } from "../host-types";

/** Preserve types when a field consists entirely of one mapped reference. */
export function mappedValue(raw: string, ctx: ActionContext): unknown {
  const path = /^\{([\w-]+(?:\.[\w-]+)*)\}$/.exec(raw.trim())?.[1];
  if (!path) return ctx.parse(raw, ctx.runMetadata);
  let value: unknown = ctx.runMetadata;
  for (const key of path.split(".")) {
    if (
      !value ||
      typeof value !== "object" ||
      !Object.hasOwn(value, key) ||
      (Array.isArray(value) && !/^\d+$/.test(key))
    )
      throw new Error("Missing field: " + path);
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}
export function boundedJson(value: unknown): string {
  const text = JSON.stringify(value);
  if (text === undefined || text.length > 64000)
    throw new Error("JSON exceeds 64,000 characters or is not serializable.");
  return text;
}
export function jsonValue(
  raw: string,
  ctx: ActionContext,
  parseMappedText = false,
): unknown {
  if (raw.length > 64000) throw new Error("JSON exceeds 64,000 characters.");
  if (/^\{[\w-]+(?:\.[\w-]+)*\}$/.test(raw.trim())) {
    const value = mappedValue(raw, ctx);
    boundedJson(value);
    if (!parseMappedText || typeof value !== "string") return value;
    try {
      return JSON.parse(value);
    } catch {
      throw new Error("Enter valid JSON or map JSON text.");
    }
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Enter valid JSON or map a complete value.");
  }
  function render(value: unknown): unknown {
    if (typeof value === "string") return ctx.parse(value, ctx.runMetadata);
    if (Array.isArray(value)) return value.map(render);
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, render(item)]),
      );
    return value;
  }
  const value = render(parsed);
  boundedJson(value);
  return value;
}
