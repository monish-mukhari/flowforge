import type { CredentialContext, HostActionRuntime } from "../host-types";
import { eventErrors } from "./validation";
import { ProviderActionError } from "./http-client";
import type { tokenDefinition } from "./token-definition";
import { boundedJson, jsonValue } from "../builtins/data-values";
type TokenRequest = {
  url: string;
  method?: "GET" | "POST" | "PATCH";
  headers?: Record<string, string>;
  body?: unknown;
  emptyResponse?: boolean;
};
async function send(
  { url, headers, body, emptyResponse, method }: TokenRequest,
  app: string,
  write: boolean,
  signal?: AbortSignal,
) {
  const timeout = AbortSignal.timeout(12000);
  const res = await fetch(url, {
    method: method ?? (body ? "POST" : "GET"),
    headers: { "Content-Type": "application/json", ...headers },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!res.ok) {
    await res.body?.cancel();
    if (write && res.status >= 500) throw new Error();
    throw new ProviderActionError(
      app +
        " rejected this request (HTTP " +
        res.status +
        "). Check the connection, permissions and fields.",
    );
  }
  if (emptyResponse) {
    await res.body?.cancel();
    return null;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = res.body?.getReader();
  if (!reader) throw new Error();
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.length;
    if (size > 2097152) {
      await reader.cancel();
      throw new Error();
    }
    chunks.push(chunk.value);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!data || typeof data !== "object" || data.errors?.length)
    throw new Error();
  return data;
}
export function tokenRuntime<K extends string>(
  def: Pick<
    ReturnType<typeof tokenDefinition<K>>,
    "key" | "credential" | "schema" | "actions" | "validation"
  >,
  execute: (context: {
    token: string;
    op: string;
    fields: Record<string, string>;
    request: (input: TokenRequest) => ReturnType<typeof send>;
  }) => Promise<unknown>,
) {
  async function call(
    token: string,
    op: string,
    fields: Record<string, string>,
    write: boolean,
    signal?: AbortSignal,
  ) {
    const app = def.key;
    if (
      !def.credential.valid(
        def.key === "linear" ? token.replace(/^Bearer /, "") : token,
      )
    )
      throw new ProviderActionError("Reconnect this account in Connections.");
    // Webhook URLs and bot tokens are secrets. Never surface raw transport errors or response bodies.
    try {
      return await execute({
        token,
        op,
        fields,
        request: (input) => send(input, app, write, signal),
      });
    } catch (error) {
      if (error instanceof ProviderActionError) throw error;
      throw new ProviderActionError(
        write
          ? app + " write outcome unknown. Check the app before replaying."
          : app +
            " could not return a valid response. Check access and inputs.",
        write ? "PROVIDER_WRITE_UNCERTAIN" : "PROVIDER_UNAVAILABLE",
      );
    }
  }
  return {
    key: def.key,
    test: (token: string) => call(token, "test", {}, false),
    versions: {
      1: async (ctx: CredentialContext) => {
        const raw = def.schema.parse(ctx.actionMetadata);
        const event = def.actions.find((e) => e.value === raw.event)!;
        const fields = Object.fromEntries(
          event.fields.map((f) => [
            f.key,
            f.acceptsJson
              ? boundedJson(jsonValue(String(raw[f.key] ?? ""), ctx))
              : ctx.parse(String(raw[f.key] ?? ""), ctx.runMetadata),
          ]),
        );
        const errors = eventErrors(
          def.actions,
          { ...raw, ...fields },
          true,
          def.validation,
        );
        if (errors.length) throw new ProviderActionError(errors.join(" "));
        const credentials = await ctx.connectionCredentials(
          String(raw.connectionId),
          def.key,
        );
        if (def.key === "telegram" && !fields.chatId) {
          fields.chatId = String(credentials.telegramUserId ?? "");
          if (!fields.chatId)
            throw new ProviderActionError(
              "Enter a Telegram chat ID or reconnect with Telegram sign-in.",
            );
        }
        return call(
          String(credentials.token ?? ""),
          event.value,
          fields,
          !event.readOnly,
          ctx.signal,
        );
      },
    },
  } satisfies HostActionRuntime & { test: (token: string) => Promise<unknown> };
}
