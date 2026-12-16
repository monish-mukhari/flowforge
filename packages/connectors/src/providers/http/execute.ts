import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { z } from "zod";
import type { CredentialContext, HostActionRuntime } from "../../host-types";
function privateAddress(address: string) {
  if (isIP(address) === 4) {
    const [a = 0, b = 0] = address.split(".").map(Number);
    return (
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a === 0
    );
  }
  const normalized = address.toLowerCase();
  return (
    normalized === "::1" ||
    normalized === "::" ||
    normalized.startsWith("fc") ||
    normalized.startsWith("fd") ||
    normalized.startsWith("fe80:")
  );
}

async function safeHttpUrl(raw: string) {
  const url = new URL(raw);
  if (url.protocol !== "https:")
    throw new Error("HTTP connector only permits HTTPS URLs");
  if (
    ["localhost", "localhost.localdomain"].includes(url.hostname.toLowerCase())
  )
    throw new Error("HTTP connector cannot access local services");
  const addresses = await lookup(url.hostname, { all: true });
  if (
    !addresses.length ||
    addresses.some(({ address }) => privateAddress(address))
  )
    throw new Error("HTTP connector cannot access private network addresses");
  return url;
}

function renderedObject(
  raw: unknown,
  metadata: Record<string, unknown>,
  parse: CredentialContext["parse"],
) {
  if (!raw) return {};
  const parsed = JSON.parse(parse(String(raw), metadata)) as unknown;
  return z.record(z.string(), z.unknown()).parse(parsed);
}

export async function execute(context: CredentialContext) {
  const { actionMetadata, runMetadata, parse } = context;

  const method = String(actionMetadata.method ?? "GET").toUpperCase();
  const url = await safeHttpUrl(
    parse(String(actionMetadata.url ?? ""), runMetadata),
  );
  const headers = renderedObject(
    actionMetadata.headers,
    runMetadata,
    parse,
  ) as Record<string, string>;
  const connectionId = actionMetadata.connectionId;
  if (typeof connectionId === "string" && connectionId) {
    const credentials = await context.connectionCredentials(
      connectionId,
      "http",
    );
    const authType = String(credentials.authType ?? "NONE");
    if (authType === "BEARER")
      headers.authorization = `Bearer ${String(credentials.token)}`;
    if (authType === "API_KEY")
      headers[String(credentials.headerName)] = String(credentials.apiKey);
    if (authType === "BASIC")
      headers.authorization = `Basic ${Buffer.from(`${String(credentials.username)}:${String(credentials.password)}`).toString("base64")}`;
  }
  const response = await fetch(url, {
    method,
    headers,
    redirect: "manual",
    ...(method !== "GET" &&
    method !== "HEAD" &&
    actionMetadata.body !== undefined
      ? { body: parse(String(actionMetadata.body), runMetadata) }
      : {}),
  });
  const body = (await response.text()).slice(0, 64_000);
  if (!response.ok)
    throw new Error(`HTTP ${response.status}: ${body.slice(0, 500)}`);
  if (method === "HEAD")
    return {
      status: response.status,
      contentType: response.headers.get("content-type"),
      contentLength: response.headers.get("content-length"),
      lastModified: response.headers.get("last-modified"),
    };
  return { status: response.status, body };
}
export const runtime: HostActionRuntime = {
  key: "http",
  versions: { 1: execute },
};
