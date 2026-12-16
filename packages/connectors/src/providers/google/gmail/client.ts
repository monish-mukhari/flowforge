import { z } from "zod";
import { gmailConfigSchema, type GmailConfig } from "./trigger-definition";

export class GmailError extends Error {
  constructor(
    message: string,
    public readonly code = "GMAIL_UNAVAILABLE",
  ) {
    super(message);
  }
}
const id = z.string().regex(/^[A-Za-z0-9_-]{1,512}$/);
const labelSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string().optional(),
});
const partSchema: z.ZodType<Part> = z.lazy(() =>
  z.object({
    partId: z.string().optional(),
    mimeType: z.string().optional(),
    filename: z.string().optional(),
    headers: z
      .array(z.object({ name: z.string(), value: z.string() }))
      .optional(),
    body: z
      .object({
        data: z.string().optional(),
        attachmentId: z.string().optional(),
        size: z.number().optional(),
      })
      .optional(),
    parts: z.array(partSchema).optional(),
  }),
);
type Part = {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string; attachmentId?: string; size?: number };
  parts?: Part[];
};
const messageSchema = z.object({
  id: z.string(),
  threadId: z.string(),
  labelIds: z.array(z.string()).default([]),
  internalDate: z.string(),
  snippet: z.string().default(""),
  payload: partSchema.optional(),
});
type Message = z.output<typeof messageSchema>;
export type GmailCandidate = {
  messageId: string;
  historyId: string;
  labelIds?: string[];
};
export type GmailCheckpoint = {
  historyId: string;
  knownLabelIds: string[];
  hasMore?: boolean;
  pending?: {
    endHistoryId: string;
    candidates: GmailCandidate[];
    changedMessageIds?: string[];
  } | null;
};
export type GmailRecord = { identity: string; data: Record<string, unknown> };
const partFields = (depth: number, data: boolean): string =>
  `partId,mimeType,filename,headers(name,value),body(attachmentId,size${data ? ",data" : ""})${depth ? `,parts(${partFields(depth - 1, data)})` : ""}`;

export class GmailClient {
  constructor(
    private readonly token: string,
    private readonly fetcher: typeof fetch = fetch,
    private readonly signal?: AbortSignal,
  ) {}
  async get(
    path: string,
    query: Record<string, string> = {},
  ): Promise<unknown> {
    return this.request(path, "GET", undefined, query);
  }
  async request(
    path: string,
    method = "GET",
    body?: unknown,
    query: Record<string, string> = {},
  ): Promise<unknown> {
    const url = new URL(
      `https://gmail.googleapis.com/gmail/v1/users/me/${path}`,
    );
    url.search = new URLSearchParams(query).toString();
    let response: Response;
    try {
      response = await this.fetcher(url, {
        headers: {
          authorization: `Bearer ${this.token}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        method,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: this.signal
          ? AbortSignal.any([this.signal, AbortSignal.timeout(10000)])
          : AbortSignal.timeout(10000),
        redirect: "error",
      });
    } catch {
      throw new GmailError(
        method === "GET"
          ? "Gmail could not be reached. Try again in a moment."
          : "Gmail write outcome is unknown. Inspect Gmail before replaying.",
        method === "GET" ? "GMAIL_UNAVAILABLE" : "GMAIL_WRITE_UNCERTAIN",
      );
    }
    if (!response.ok) {
      if (response.status === 401)
        throw new GmailError(
          "Reconnect your Gmail account in Setup.",
          "GMAIL_RECONNECT_REQUIRED",
        );
      if (response.status === 403)
        throw new GmailError(
          "Gmail access is unavailable. Enable the Gmail API and reconnect with the required permissions.",
          "GMAIL_PERMISSION_REQUIRED",
        );
      if (response.status === 404 && path === "history")
        throw new GmailError(
          "The Gmail history checkpoint expired. Republish to establish a new baseline; missed events are not replayed automatically.",
          "GMAIL_HISTORY_EXPIRED",
        );
      if (response.status === 404 && /^(messages|threads)\//.test(path))
        throw new GmailError(
          "This Gmail message is no longer available.",
          "GMAIL_MESSAGE_GONE",
        );
      if (response.status === 429)
        throw new GmailError(
          "Gmail is rate limiting this account. Polling will retry later.",
          "GMAIL_RATE_LIMITED",
        );
      throw new GmailError(
        `Gmail returned HTTP ${response.status}. Try again later.`,
      );
    }
    const reader = response.body?.getReader();
    if (!reader) throw new GmailError("Gmail returned an empty response.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      size += item.value.length;
      if (size > 2097152) {
        await reader.cancel();
        throw new GmailError(
          "Gmail message exceeded the response limit.",
          "GMAIL_RESPONSE_TOO_LARGE",
        );
      }
      chunks.push(item.value);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw new GmailError("Gmail returned an invalid response.");
    }
  }
  async labels() {
    return z
      .object({ labels: z.array(labelSchema).default([]) })
      .parse(await this.get("labels")).labels;
  }
  async baseline(): Promise<GmailCheckpoint> {
    const profile = z
      .object({ historyId: z.string().regex(/^\d+$/) })
      .parse(await this.get("profile"));
    const labels = await this.labels();
    return {
      historyId: profile.historyId,
      knownLabelIds: labels.map((item) => item.id),
      pending: null,
    };
  }
  async message(messageId: string) {
    const path = `messages/${id.parse(messageId)}`;
    const fields = (includeData: boolean) =>
      `id,threadId,labelIds,internalDate,snippet,payload(${partFields(7, includeData)})`;
    try {
      return messageSchema.parse(
        await this.get(path, { format: "full", fields: fields(true) }),
      );
    } catch (error) {
      if (
        !(error instanceof GmailError) ||
        error.code !== "GMAIL_RESPONSE_TOO_LARGE"
      )
        throw error;
      return messageSchema.parse(
        await this.get(path, { format: "full", fields: fields(false) }),
      );
    }
  }
  async thread(threadId: string) {
    return z
      .object({
        messages: z
          .array(
            z.object({
              id: z.string(),
              internalDate: z.string(),
              labelIds: z.array(z.string()).default([]),
            }),
          )
          .default([]),
      })
      .parse(
        await this.get(`threads/${id.parse(threadId)}`, {
          format: "metadata",
          fields: "messages(id,internalDate,labelIds)",
        }),
      ).messages;
  }
  async matches(message: Message, search: string) {
    if (!search) return true;
    const header = message.payload?.headers?.find(
      (item) => item.name.toLowerCase() === "message-id",
    )?.value;
    const received = Math.floor(Number(message.internalDate) / 1000);
    const safeHeader =
      header && !/[\r\n]/.test(header)
        ? header.replace(/^<|>$/g, "").replace(/["\\]/g, "")
        : "";
    const q = `(${search}) ${safeHeader ? `rfc822msgid:"${safeHeader}"` : `after:${received - 1} before:${received + 2}`}`;
    let pageToken = "";
    for (let page = 0; page < 10; page++) {
      const result = z
        .object({
          messages: z.array(z.object({ id: z.string() })).default([]),
          nextPageToken: z.string().optional(),
        })
        .parse(
          await this.get("messages", {
            q,
            maxResults: "100",
            ...(pageToken ? { pageToken } : {}),
          }),
        );
      if (result.messages.some((item) => item.id === message.id)) return true;
      if (!result.nextPageToken) return false;
      pageToken = result.nextPageToken;
    }
    throw new GmailError(
      "Gmail search returned too many candidates. Narrow the search query; no checkpoint was advanced.",
      "GMAIL_SEARCH_TOO_BROAD",
    );
  }
  async preview(raw: unknown): Promise<GmailRecord[]> {
    const config = gmailConfigSchema.parse(raw);
    if (config.event === "new_label")
      return (await this.labels())
        .filter((item) => item.type === "user")
        .slice(0, 20)
        .map((item) => ({
          identity: `label:${item.id}`,
          data: { ...item, event: config.event },
        }));
    const q =
      `${config.search ? `(${config.search}) ` : ""}${config.event === "new_attachment" ? "has:attachment " : config.event === "new_unread" ? "is:unread " : config.event === "new_important" ? "is:important " : ""}${config.event === "new_starred_email" ? "is:starred " : ""}`.trim();
    const listed = z
      .object({ messages: z.array(z.object({ id: z.string() })).default([]) })
      .parse(
        await this.get("messages", {
          maxResults: "10",
          ...(config.labelId ? { labelIds: config.labelId } : {}),
          ...(q ? { q } : {}),
        }),
      );
    const output: GmailRecord[] = [];
    for (const entry of listed.messages) {
      try {
        output.push(...messageRecords(await this.message(entry.id), config));
      } catch (error) {
        if (
          !(error instanceof GmailError) ||
          error.code !== "GMAIL_MESSAGE_GONE"
        )
          throw error;
      }
    }
    return Array.from(
      new Map(output.map((item) => [item.identity, item])).values(),
    ).slice(0, 50);
  }
}
function flatten(part: Part | undefined, depth = 0): Part[] {
  if (!part || depth > 12) return [];
  return [
    part,
    ...(part.parts ?? []).flatMap((child) => flatten(child, depth + 1)),
  ];
}
export function messageRecords(
  message: Message,
  config: GmailConfig,
): GmailRecord[] {
  const header = (name: string) =>
    message.payload?.headers
      ?.find((item) => item.name.toLowerCase() === name)
      ?.value.slice(0, 2000) ?? "";
  const parts = flatten(message.payload);
  const texts = parts
    .filter(
      (part) =>
        part.mimeType === "text/plain" && !part.filename && part.body?.data,
    )
    .map((part) => Buffer.from(part.body!.data!, "base64url").toString("utf8"));
  const text = texts.join("\n");
  const attachments = parts
    .filter((part) => part.filename)
    .slice(0, 50)
    .map((part) => ({
      attachmentId: part.body?.attachmentId ?? "",
      partId: part.partId ?? "",
      filename: part.filename!.slice(0, 500),
      mimeType: (part.mimeType || "application/octet-stream").slice(0, 200),
      size: part.body?.size ?? 0,
      messageId: message.id,
    }));
  const data = {
    id: message.id,
    messageId: message.id,
    threadId: message.threadId,
    labelIds: message.labelIds,
    receivedAt: new Date(Number(message.internalDate)).toISOString(),
    subject: header("subject"),
    from: header("from"),
    to: header("to"),
    cc: header("cc"),
    date: header("date"),
    snippet: message.snippet.slice(0, 2000),
    text: text.slice(0, 12000),
    textTruncated: text.length > 12000 || (!text && Boolean(message.snippet)),
    event: config.event,
  };
  if (config.event === "new_attachment")
    return attachments.map((attachment) => ({
      identity: `attachment:${message.id}:${attachment.partId || attachment.attachmentId}`,
      data: { ...data, attachment },
    }));
  const conversation = [
    "new_conversation",
    "new_labeled_conversation",
  ].includes(config.event);
  return [
    {
      identity: `${conversation ? "thread" : "message"}:${conversation ? message.threadId : message.id}`,
      data: { ...data, attachments },
    },
  ];
}
export async function gmailDelta(
  client: GmailClient,
  raw: unknown,
  state: GmailCheckpoint,
  publishedAt: Date,
  now = Date.now(),
): Promise<{ records: GmailRecord[]; checkpoint: GmailCheckpoint }> {
  const config = gmailConfigSchema.parse(raw);
  if (config.event === "new_label") {
    const labels = await client.labels();
    const fresh = labels.filter(
      (item) => item.type === "user" && !state.knownLabelIds.includes(item.id),
    );
    const selected = fresh.slice(0, 50);
    const known = new Set([
      ...state.knownLabelIds,
      ...selected.map((item) => item.id),
    ]);
    return {
      records: selected.map((item) => ({
        identity: `label:${item.id}`,
        data: { ...item, event: config.event },
      })),
      checkpoint: {
        ...state,
        hasMore: fresh.length > selected.length,
        knownLabelIds: labels
          .filter((item) => item.type !== "user" || known.has(item.id))
          .map((item) => item.id),
      },
    };
  }
  let pending = state.pending;
  let hasMore = Boolean(state.hasMore);
  if (!pending) {
    const response = z
      .object({
        historyId: z.string().regex(/^\d+$/),
        nextPageToken: z.string().optional(),
        history: z
          .array(
            z.object({
              id: z.string().regex(/^\d+$/),
              messagesAdded: z
                .array(z.object({ message: z.object({ id: z.string() }) }))
                .optional(),
              labelsAdded: z
                .array(
                  z.object({
                    message: z.object({ id: z.string() }),
                    labelIds: z.array(z.string()),
                  }),
                )
                .optional(),
            }),
          )
          .default([]),
      })
      .parse(
        await client.get("history", {
          startHistoryId: state.historyId,
          maxResults: "25",
        }),
      );
    hasMore = Boolean(response.nextPageToken);
    const labelEvent = [
      "new_labeled_email",
      "new_labeled_conversation",
      "new_starred_email",
    ].includes(config.event);
    const candidates = response.history.flatMap((entry) =>
      labelEvent
        ? (entry.labelsAdded ?? [])
            .filter((change) =>
              change.labelIds.includes(
                config.event === "new_starred_email"
                  ? "STARRED"
                  : config.labelId,
              ),
            )
            .map((change) => ({
              messageId: change.message.id,
              historyId: entry.id,
              labelIds: change.labelIds,
            }))
        : (entry.messagesAdded ?? []).map((change) => ({
            messageId: change.message.id,
            historyId: entry.id,
          })),
    );
    if (candidates.length > 5000)
      throw new GmailError(
        "This Gmail history page is too large. No checkpoint was advanced.",
        "GMAIL_BATCH_TOO_LARGE",
      );
    pending = {
      endHistoryId: response.nextPageToken
        ? (response.history.at(-1)?.id ?? state.historyId)
        : response.historyId,
      candidates: Array.from(
        new Map(candidates.map((item) => [item.messageId, item])).values(),
      ),
      changedMessageIds: candidates.map((item) => item.messageId),
    };
  }
  const batchSize = config.event === "new_attachment" ? 1 : 25;
  const current = pending.candidates.slice(0, batchSize),
    remaining = pending.candidates.slice(batchSize);
  const allChanged = new Set(
    pending.changedMessageIds ??
      pending.candidates.map((item) => item.messageId),
  );
  const threadChecks = new Map<string, Promise<boolean>>();
  async function newlyLabeledThread(threadId: string): Promise<boolean> {
    const missing = new Set(
      (await client.thread(threadId))
        .filter(
          (item) =>
            item.labelIds.includes(config.labelId) && !allChanged.has(item.id),
        )
        .map((item) => item.id),
    );
    if (!missing.size) return true;
    // A bulk thread-label operation may span history pages. Inspect the remaining
    // history before deciding that another message was already labeled earlier.
    let pageToken = "";
    for (let page = 0; page < 20; page++) {
      const changes = z
        .object({
          nextPageToken: z.string().optional(),
          history: z
            .array(
              z.object({
                labelsAdded: z
                  .array(
                    z.object({
                      message: z.object({ id: z.string() }),
                      labelIds: z.array(z.string()),
                    }),
                  )
                  .optional(),
              }),
            )
            .default([]),
        })
        .parse(
          await client.get("history", {
            startHistoryId: state.historyId,
            maxResults: "500",
            ...(pageToken ? { pageToken } : {}),
          }),
        );
      for (const entry of changes.history)
        for (const change of entry.labelsAdded ?? [])
          if (change.labelIds.includes(config.labelId))
            missing.delete(change.message.id);
      if (!missing.size) return true;
      if (!changes.nextPageToken) return false;
      pageToken = changes.nextPageToken;
    }
    throw new GmailError(
      "Gmail conversation history is too large to verify in one poll. No checkpoint was advanced.",
      "GMAIL_BATCH_TOO_LARGE",
    );
  }
  const records: GmailRecord[] = [];
  for (let offset = 0; offset < current.length; offset += 5) {
    const batch = await Promise.all(
      current.slice(offset, offset + 5).map(async (candidate) => {
        let message: Message;
        try {
          message = await client.message(candidate.messageId);
        } catch (error) {
          if (
            error instanceof GmailError &&
            error.code === "GMAIL_MESSAGE_GONE"
          )
            return [];
          throw error;
        }
        if (config.labelId && !message.labelIds.includes(config.labelId))
          return [];
        if (
          config.event === "new_unread" &&
          !message.labelIds.includes("UNREAD")
        )
          return [];
        if (
          config.event === "new_important" &&
          !message.labelIds.includes("IMPORTANT")
        )
          return [];
        const receivedAt = Number(message.internalDate);
        if (
          [
            "new_email",
            "new_email_matching_search",
            "new_unread",
            "new_important",
            "new_attachment",
            "new_conversation",
          ].includes(config.event) &&
          receivedAt < Math.max(publishedAt.getTime(), now - 3600000)
        )
          return [];
        if (
          config.event === "new_starred_email" &&
          (!message.labelIds.includes("STARRED") ||
            receivedAt < now - 172800000)
        )
          return [];
        if (!(await client.matches(message, config.search))) return [];
        if (config.event === "new_conversation") {
          const thread = await client.thread(message.threadId);
          if (
            thread.some(
              (item) =>
                Number(item.internalDate) <
                Math.max(publishedAt.getTime(), now - 3600000),
            )
          )
            return [];
        }
        if (config.event === "new_labeled_conversation") {
          let check = threadChecks.get(message.threadId);
          if (!check) {
            check = newlyLabeledThread(message.threadId);
            threadChecks.set(message.threadId, check);
          }
          if (!(await check)) return [];
        }
        return messageRecords(message, config);
      }),
    );
    records.push(...batch.flat());
  }
  return {
    records: Array.from(
      new Map(records.map((item) => [item.identity, item])).values(),
    ),
    checkpoint: {
      ...state,
      hasMore,
      historyId: remaining.length ? state.historyId : pending.endHistoryId,
      pending: remaining.length ? { ...pending, candidates: remaining } : null,
    },
  };
}
