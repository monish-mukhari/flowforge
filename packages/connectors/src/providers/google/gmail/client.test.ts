import { describe, expect, it, vi } from "vitest";
import { GmailClient, gmailDelta } from "./client";
import { GMAIL_EVENTS, gmailConfigSchema } from "./trigger-definition";

const now = Date.parse("2026-12-05T10:00:00Z");
const published = new Date(now - 60000);
const configuration = (event = "new_email", extra = {}) => ({
  event,
  connectionId: "00000000-0000-4000-8000-000000000001",
  ...extra,
});
const checkpoint = { historyId: "100", knownLabelIds: ["INBOX"] };
function message(id = "m1", extra = {}) {
  return {
    id,
    threadId: "t1",
    internalDate: String(now - 1000),
    labelIds: ["INBOX", "Label_1", "STARRED", "UNREAD", "IMPORTANT"],
    payload: {
      headers: [
        { name: "Subject", value: "Invoice" },
        { name: "Message-ID", value: `<${id}@example.com>` },
      ],
      parts: [
        {
          mimeType: "text/plain",
          body: { data: Buffer.from("Invoice details").toString("base64url") },
        },
        {
          partId: "1",
          filename: "invoice.pdf",
          mimeType: "application/pdf",
          body: { attachmentId: "a1", size: 42 },
        },
      ],
    },
    ...extra,
  };
}
function fixture(overrides: Record<string, unknown> = {}) {
  const routes: Record<string, unknown> = {
    profile: { historyId: "100" },
    labels: {
      labels: [
        { id: "INBOX", name: "INBOX", type: "system" },
        { id: "Label_1", name: "Invoices", type: "user" },
      ],
    },
    history: {
      historyId: "110",
      history: [
        {
          id: "105",
          messagesAdded: [{ message: { id: "m1" } }],
          labelsAdded: [
            { message: { id: "m1" }, labelIds: ["Label_1", "STARRED"] },
          ],
        },
      ],
    },
    messages: { messages: [{ id: "m1" }] },
    "messages/m1": message(),
    "threads/t1": { messages: [message()] },
    ...overrides,
  };
  const fetcher = vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    expect(url.origin).toBe("https://gmail.googleapis.com");
    expect(url.toString()).not.toContain("fixture-token");
    const data = routes[url.pathname.split("/users/me/")[1]!];
    if (data instanceof Response) return data.clone();
    if (!data) throw new Error(`Unexpected Gmail path ${url.pathname}`);
    return Response.json(data);
  });
  return {
    client: new GmailClient("fixture-token", fetcher as typeof fetch),
    fetcher,
  };
}
describe("Gmail triggers", () => {
  it("requires a Gmail account, a supported event, and event-specific fields", () => {
    expect(gmailConfigSchema.safeParse({ event: "new_email" }).success).toBe(
      false,
    );
    expect(
      gmailConfigSchema.safeParse(configuration("new_email_matching_search"))
        .success,
    ).toBe(false);
    expect(
      gmailConfigSchema.safeParse(configuration("new_labeled_email")).success,
    ).toBe(false);
    expect(
      gmailConfigSchema.safeParse(
        configuration("new_email", { intervalSeconds: 59 }),
      ).success,
    ).toBe(false);
  });
  it.each(GMAIL_EVENTS.map((item) => item.value))(
    "previews %s without changing a runtime checkpoint",
    async (event) => {
      const { client, fetcher } = fixture();
      const records = await client.preview(
        configuration(event, {
          labelId: "Label_1",
          search: event === "new_email_matching_search" ? "invoice" : "",
        }),
      );
      expect(records).toHaveLength(1);
      expect(records[0]!.data.event).toBe(event);
      expect(
        fetcher.mock.calls.every(([url]) => !String(url).includes("/history")),
      ).toBe(true);
      expect(JSON.stringify(records)).not.toContain("fixture-token");
    },
  );
  it.each([
    "new_email",
    "new_attachment",
    "new_conversation",
    "new_email_matching_search",
  ])("uses messagesAdded and advances the cursor for %s", async (event) => {
    const { client } = fixture();
    const result = await gmailDelta(
      client,
      configuration(event, {
        search: event === "new_email_matching_search" ? "invoice" : "",
      }),
      checkpoint,
      published,
      now,
    );
    expect(result.records).toHaveLength(1);
    expect(result.checkpoint.historyId).toBe("110");
    if (event === "new_attachment")
      expect(result.records[0]!.data.attachment).toMatchObject({
        filename: "invoice.pdf",
        size: 42,
      });
    else expect(result.records[0]!.data.text).toBe("Invoice details");
  });
  it.each([
    "new_labeled_email",
    "new_labeled_conversation",
    "new_starred_email",
  ])("uses labelsAdded for %s", async (event) => {
    const { client } = fixture();
    const result = await gmailDelta(
      client,
      configuration(event, { labelId: "Label_1" }),
      checkpoint,
      published,
      now,
    );
    expect(result.records).toHaveLength(1);
  });
  it("does not treat a reply as a new conversation", async () => {
    const { client } = fixture({
      "threads/t1": {
        messages: [
          message("older", { internalDate: String(now - 86400000) }),
          message(),
        ],
      },
    });
    expect(
      (
        await gmailDelta(
          client,
          configuration("new_conversation"),
          checkpoint,
          published,
          now,
        )
      ).records,
    ).toHaveLength(0);
  });
  it("does not trigger a labeled conversation again when a reply inherits its label", async () => {
    const { client } = fixture({
      "threads/t1": { messages: [message("older"), message()] },
    });
    expect(
      (
        await gmailDelta(
          client,
          configuration("new_labeled_conversation", { labelId: "Label_1" }),
          checkpoint,
          published,
          now,
        )
      ).records,
    ).toHaveLength(0);
  });
  it("ignores old mail for arrival triggers, but accepts newly labeled older mail", async () => {
    const { client } = fixture({
      "messages/m1": message("m1", { internalDate: String(now - 86400000) }),
    });
    expect(
      (await gmailDelta(client, configuration(), checkpoint, published, now))
        .records,
    ).toHaveLength(0);
    expect(
      (
        await gmailDelta(
          client,
          configuration("new_labeled_email", { labelId: "Label_1" }),
          checkpoint,
          published,
          now,
        )
      ).records,
    ).toHaveLength(1);
  });
  it("ignores stars on mail older than two days", async () => {
    const { client } = fixture({
      "messages/m1": message("m1", {
        internalDate: String(now - 3 * 86400000),
      }),
    });
    expect(
      (
        await gmailDelta(
          client,
          configuration("new_starred_email"),
          checkpoint,
          published,
          now,
        )
      ).records,
    ).toHaveLength(0);
  });
  it("compares new labels against the published baseline", async () => {
    const { client } = fixture();
    const first = await gmailDelta(
      client,
      configuration("new_label"),
      checkpoint,
      published,
      now,
    );
    expect(first.records.map((item) => item.identity)).toEqual([
      "label:Label_1",
    ]);
    expect(
      (
        await gmailDelta(
          client,
          configuration("new_label"),
          first.checkpoint,
          published,
          now,
        )
      ).records,
    ).toHaveLength(0);
  });
  it("retains unprocessed candidates and commits only the completed page boundary", async () => {
    const { client } = fixture();
    const state = {
      ...checkpoint,
      pending: {
        endHistoryId: "110",
        candidates: Array.from({ length: 26 }, () => ({
          messageId: "m1",
          historyId: "105",
        })),
      },
    };
    const first = await gmailDelta(
      client,
      configuration(),
      state,
      published,
      now,
    );
    expect(first.checkpoint.historyId).toBe("100");
    expect(first.checkpoint.pending?.candidates).toHaveLength(1);
    expect(
      (
        await gmailDelta(
          client,
          configuration(),
          first.checkpoint,
          published,
          now,
        )
      ).checkpoint.historyId,
    ).toBe("110");
  });
  it("uses the last processed history entry rather than the mailbox head when more pages exist", async () => {
    const { client } = fixture({
      history: {
        historyId: "999",
        nextPageToken: "page2",
        history: [{ id: "105", messagesAdded: [{ message: { id: "m1" } }] }],
      },
    });
    expect(
      (await gmailDelta(client, configuration(), checkpoint, published, now))
        .checkpoint.historyId,
    ).toBe("105");
  });
  it.each([
    [401, "GMAIL_RECONNECT_REQUIRED"],
    [403, "GMAIL_PERMISSION_REQUIRED"],
    [404, "GMAIL_HISTORY_EXPIRED"],
    [429, "GMAIL_RATE_LIMITED"],
    [503, "GMAIL_UNAVAILABLE"],
  ])("preserves a useful safe error for HTTP %s", async (status, code) => {
    const { client } = fixture({
      history: new Response("private provider diagnostic", {
        status: Number(status),
      }),
    });
    await expect(
      gmailDelta(client, configuration(), checkpoint, published, now),
    ).rejects.toMatchObject({ code });
    expect(checkpoint.historyId).toBe("100");
  });
});
