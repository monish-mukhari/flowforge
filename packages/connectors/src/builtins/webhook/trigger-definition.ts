import { z } from "zod";
export const WEBHOOK_EVENTS = [
  {
    value: "catch_hook",
    label: "Catch Hook",
    kind: "Instant",
    description:
      "Receives a JSON request or GET query parameters. Optionally select a nested child key.",
  },
  {
    value: "catch_raw_hook",
    label: "Catch Raw Hook",
    kind: "Instant",
    description:
      "Receives the unparsed UTF-8 body, method, query parameters, and safe headers. Up to 256 KB.",
  },
  {
    value: "retrieve_poll",
    label: "Retrieve Poll",
    kind: "Polling",
    description:
      "Checks a public HTTPS JSON endpoint for new records on a schedule.",
  },
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number]["value"];
const path = z
  .string()
  .trim()
  .max(200)
  .refine(
    (value) =>
      !value ||
      value
        .split(".")
        .every(
          (part) =>
            /^[A-Za-z0-9_-]+$/.test(part) &&
            !["__proto__", "prototype", "constructor"].includes(part),
        ),
    "Use a dot-separated field path without reserved keys",
  );
export const pollingConfigSchema = z
  .object({
    method: z.literal("GET").default("GET"),
    event: z.literal("retrieve_poll").default("retrieve_poll"),
    url: z
      .string()
      .trim()
      .url()
      .refine((raw) => {
        try {
          const u = new URL(raw);
          return u.protocol === "https:" && !u.username && !u.password;
        } catch {
          return false;
        }
      }, "Enter a public HTTPS URL without credentials"),
    intervalSeconds: z.coerce.number().int().min(10).max(86400).default(60),
    key: path.default(""),
    deduplicationKey: path.default(""),
    connectionId: z.union([z.string().uuid(), z.literal("")]).optional(),
    headers: z
      .union([z.string().max(8000), z.record(z.string(), z.string())])
      .optional(),
  })
  .passthrough();
export function pollHeaders(raw: unknown): Record<string, string> {
  const parsed =
    typeof raw === "string" ? (raw.trim() ? JSON.parse(raw) : {}) : (raw ?? {});
  let source = parsed;
  if (Array.isArray(parsed)) {
    const rows = z
      .array(
        z.object({ key: z.string().max(100), value: z.string().max(4000) }),
      )
      .max(20)
      .parse(parsed)
      .filter((row) => row.key.trim() || row.value);
    if (rows.some((row) => !row.key.trim()))
      throw new Error("Every header value needs a name");
    if (
      new Set(rows.map((row) => row.key.trim().toLowerCase())).size !==
      rows.length
    )
      throw new Error("Header names must be unique");
    source = Object.fromEntries(rows.map((row) => [row.key.trim(), row.value]));
  }
  const headers = z.record(z.string(), z.string().max(4000)).parse(source);
  if (Object.keys(headers).length > 20)
    throw new Error("Use at most 20 headers");
  for (const key of Object.keys(headers)) {
    if (
      !/^[A-Za-z0-9-]{1,100}$/.test(key) ||
      /authorization|cookie|token|secret|api.?key|^host$|^content-length$|^connection$/i.test(
        key,
      )
    )
      throw new Error("Use a saved HTTP connection for authentication headers");
  }
  return headers;
}

export const webhookConfigSchema = z
  .record(z.string(), z.unknown())
  .transform((metadata) => {
    const event = metadata.event ?? "catch_hook";
    if (!["catch_hook", "catch_raw_hook"].includes(String(event)))
      throw new Error("Choose a supported trigger event");
    return {
      ...metadata,
      event,
      childKey:
        event === "catch_hook" ? path.parse(metadata.childKey ?? "") : "",
    };
  });
export const validatedPollingConfigSchema = pollingConfigSchema.transform(
  (config) => {
    pollHeaders(config.headers);
    return config;
  },
);
