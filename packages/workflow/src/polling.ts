import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { request } from "node:https";
import {
  atPath,
  pollHeaders,
  pollingConfigSchema,
  recordsFrom,
} from "./triggers";

export function publicAddress(raw: string): boolean {
  const address = raw.toLowerCase().replace(/^\[|\]$/g, "");
  if (isIP(address) === 4) {
    const [a = 0, b = 0] = address.split(".").map(Number);
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0)) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  const [prefix, segment] = address.split(":");
  const special2001 = prefix === "2001" && parseInt(segment || "0", 16) < 0x200;
  // Permit global unicast only; reject mapped IPv4, loopback, link-local and ULA.
  return (
    isIP(address) === 6 &&
    /^[23]/.test(address) &&
    !special2001 &&
    !address.startsWith("2002:") &&
    !address.startsWith("2001:0:") &&
    !address.startsWith("2001:db8:")
  );
}
export async function fetchPublicJson(
  url: URL,
  headers: Record<string, string>,
) {
  if (url.protocol !== "https:" || url.username || url.password)
    throw new Error("Polling requires a public HTTPS URL without credentials");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host)
    ? [{ address: host, family: isIP(host) }]
    : await Promise.race([
        lookup(host, { all: true }),
        new Promise<never>((_, reject) => {
          const timer = setTimeout(
            () => reject(new Error("DNS lookup timed out")),
            5000,
          );
          timer.unref();
        }),
      ]);
  if (
    !addresses.length ||
    addresses.some((item) => !publicAddress(item.address))
  )
    throw new Error("Polling cannot access private or local network addresses");
  const chosen = addresses.find((item) => item.family === 4) ?? addresses[0]!;
  const body = await new Promise<string>((resolve, reject) => {
    const req = request(
      url,
      {
        method: "GET",
        headers,
        family: chosen.family,
        lookup: (_host, _options, callback) =>
          callback(null, chosen.address, chosen.family),
        signal: AbortSignal.timeout(10000),
      },
      (response) => {
        if (
          !response.statusCode ||
          response.statusCode < 200 ||
          response.statusCode >= 300
        ) {
          response.resume();
          reject(
            new Error(
              response.statusCode &&
              response.statusCode >= 300 &&
              response.statusCode < 400
                ? "Polling URLs must not redirect. Use the final HTTPS URL."
                : `Polling endpoint returned HTTP ${response.statusCode}`,
            ),
          );
          return;
        }
        let length = 0;
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => {
          length += chunk.length;
          if (length > 262144)
            req.destroy(new Error("Polling response exceeds 256 KB"));
          else chunks.push(chunk);
        });
        response.on("error", reject);
        response.on("end", () =>
          resolve(Buffer.concat(chunks).toString("utf8")),
        );
      },
    );
    req.on("error", reject);
    req.end();
  });
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new Error("The polling endpoint must return valid JSON");
  }
}
export function recordIdentity(record: Record<string, unknown>, key: string) {
  const identity = key ? atPath(record, key) : record;
  if (
    key &&
    (identity === undefined ||
      identity === null ||
      !["string", "number"].includes(typeof identity))
  )
    throw new Error(
      "The deduplication key must resolve to a string or number in every record",
    );
  return createHash("sha256")
    .update(
      JSON.stringify(identity, (_key, value) =>
        value && typeof value === "object" && !Array.isArray(value)
          ? Object.fromEntries(
              Object.keys(value)
                .sort()
                .map((name) => [name, value[name]]),
            )
          : value,
      ),
    )
    .digest("hex");
}
export async function pollRecords(
  raw: unknown,
  authentication: Record<string, string> = {},
  fetcher = fetchPublicJson,
) {
  const config = pollingConfigSchema.parse(raw);
  const value = await fetcher(new URL(config.url), {
    accept: "application/json",
    ...pollHeaders(config.headers),
    ...authentication,
  });
  const records = recordsFrom(value, config.key);
  const unique = new Map(
    records.map((record) => [
      recordIdentity(record, config.deduplicationKey),
      record,
    ]),
  );
  return Array.from(unique, ([identity, record]) => ({ identity, record }));
}
