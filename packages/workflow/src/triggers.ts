import { z } from "zod";
export { WEBHOOK_EVENTS,triggerEvent,triggerConfig,triggerConfigErrors,pollHeaders,pollingConfigSchema } from "@repo/connectors/triggers";
export type { WebhookEvent } from "@repo/connectors/triggers";
export function atPath(value: unknown, dotted: string): unknown {
  if (!dotted) return value;
  let current: unknown[] = [value];
  for (const key of dotted.split("."))
    current = current.flatMap((item) =>
      (Array.isArray(item) ? item : [item]).map((entry) =>
        entry && typeof entry === "object" && Object.hasOwn(entry, key)
          ? (entry as Record<string, unknown>)[key]
          : undefined,
      ),
    );
  return current.length === 1 ? current[0] : current;
}
export function recordsFrom(
  value: unknown,
  key = "",
): Record<string, unknown>[] {
  const found = atPath(value, key);
  const records = Array.isArray(found) ? found.flat(1) : [found];
  if (records.length > 50)
    throw new Error("A trigger request may contain at most 50 records");
  if (
    records.some(
      (item) => !item || typeof item !== "object" || Array.isArray(item),
    )
  )
    throw new Error(
      key
        ? "The selected key must resolve to an object or an array of objects"
        : "Send a JSON object or an array of objects",
    );
  return records as Record<string, unknown>[];
}
export function safeRequestHeaders(
  headers: Record<string, string | string[] | undefined>,
) {
  return Object.fromEntries(
    Object.entries(headers)
      .filter(
        ([key]) =>
          !/authorization|cookie|token|secret|api.?key|signature/i.test(key),
      )
      .map(([key, value]) => [
        key,
        Array.isArray(value) ? value.join(", ") : (value ?? ""),
      ]),
  );
}
export function webhookRecords(input: {
  config: Record<string, unknown>;
  method: string;
  body: Buffer | string;
  headers: Record<string, string | string[] | undefined>;
  query: unknown;
}) {
  const rawBody =
    typeof input.body === "string"
      ? input.body
      : new TextDecoder("utf-8", { fatal: true }).decode(input.body);
  if (input.config.event === "catch_raw_hook")
    return [
      {
        rawBody,
        headers: safeRequestHeaders(input.headers),
        method: input.method,
        query: input.query,
      },
    ];
  const value =
    input.method === "GET" ? input.query : JSON.parse(rawBody || "{}");
  return recordsFrom(value, String(input.config.childKey ?? ""));
}
