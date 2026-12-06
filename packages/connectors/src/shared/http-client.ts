import { z } from "zod";
export class ProviderActionError extends Error {
  constructor(
    message: string,
    public readonly code = "PROVIDER_ACTION_FAILED",
  ) {
    super(message);
  }
}
export class ProviderApi {
  constructor(
    private readonly provider:
      | "google-sheets"
      | "slack"
      | { key: string; baseUrl: string; requiresOk?: boolean },
    private readonly token: string,
    private readonly signal?: AbortSignal,
    private readonly fetcher: typeof fetch = fetch,
  ) {}
  async request(
    path: string,
    method = "GET",
    body?: unknown,
    query: Record<string, string> = {},
  ): Promise<Record<string, any>> {
    // String names are retained for old callers; new providers supply a descriptor.
    const descriptor =
      typeof this.provider === "string"
        ? {
            key: this.provider,
            baseUrl:
              this.provider === "slack"
                ? "https://slack.com/api/"
                : "https://sheets.googleapis.com/v4/",
            requiresOk: this.provider === "slack",
          }
        : this.provider;
    const url = new URL(path, descriptor.baseUrl);
    url.search = new URLSearchParams(query).toString();
    let response: Response;
    try {
      response = await this.fetcher(url, {
        method,
        redirect: "error",
        signal: this.signal
          ? AbortSignal.any([this.signal, AbortSignal.timeout(10000)])
          : AbortSignal.timeout(10000),
        headers: {
          authorization: `Bearer ${this.token}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      throw new ProviderActionError(
        method === "GET"
          ? `${descriptor.key} could not be reached. Try again later.`
          : `${descriptor.key} write outcome is unknown. Inspect the app before replaying.`,
        method === "GET" ? "PROVIDER_UNAVAILABLE" : "PROVIDER_WRITE_UNCERTAIN",
      );
    }
    const reader = response.body?.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    if (!reader)
      throw new ProviderActionError("The app returned an empty response.");
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.length;
      if (size > 2097152) {
        await reader.cancel();
        throw new ProviderActionError(
          "The app response exceeds 2 MB. Select a smaller range.",
          "PROVIDER_RESPONSE_TOO_LARGE",
        );
      }
      parts.push(next.value);
    }
    let result: Record<string, any>;
    try {
      result = z
        .record(z.string(), z.unknown())
        .parse(JSON.parse(Buffer.concat(parts).toString("utf8")));
    } catch {
      throw new ProviderActionError("The app returned an invalid response.");
    }
    if (!response.ok || (descriptor.requiresOk && result.ok !== true)) {
      const slackError = typeof result.error === "string" ? result.error : "";
      if (
        response.status === 401 ||
        ["invalid_auth", "token_revoked", "token_expired"].includes(slackError)
      )
        throw new ProviderActionError(
          "Reconnect this account in Setup.",
          "CONNECTION_RECONNECT_REQUIRED",
        );
      if (response.status === 403 || slackError === "missing_scope")
        throw new ProviderActionError(
          "Reconnect this account to grant this event's required permissions.",
          "CONNECTION_PERMISSIONS_REQUIRED",
        );
      if (response.status === 429 || slackError === "ratelimited")
        throw new ProviderActionError(
          "The app is rate limiting requests. Retry later.",
          "PROVIDER_RATE_LIMITED",
        );
      throw new ProviderActionError(
        `${descriptor.key} could not complete this event (HTTP ${response.status}${/^[a-z_]{1,60}$/.test(slackError) ? `, ${slackError}` : ""}).`,
      );
    }
    return result;
  }
}
