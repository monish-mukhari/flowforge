import { isBusiness } from "@repo/connectors/providers/business/services";
import { isTokenApp } from "@repo/connectors/token-connections";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ACTION_CATALOG,
  GMAIL_ACTIONS,
  SHEETS_ACTIONS,
  SLACK_ACTIONS,
  actionConfigurationErrors,
  missingScopes,
} from "./action-events";
import {
  executeGmailAction,
  executeSheetsAction,
  executeSlackAction,
  ProviderApi,
  sheetRange,
} from "./provider-actions";
import { GmailClient } from "./gmail";
const connectionId = "00000000-0000-4000-8000-000000000001";
const base = {
  connectionId,
  messageId: "mail1",
  threadId: "thread1",
  labelIds: '["IMPORTANT","Label_1"]',
  subject: "A subject",
  body: "Hello",
  to: "recipient@example.invalid",
  name: "Reports",
  query: "invoice",
  filename: "invoice.pdf",
  spreadsheetId: "sheet1",
  sheetId: "7",
  row: "2",
  column: "0",
  lookupValue: "Ada",
  values: '["Ada","ada@example.invalid"]',
  title: "New worksheet",
  headers: '["Name","Email"]',
  a1Range: "A1:B10",
  destinationSpreadsheetId: "other-sheet",
  frozenRows: "1",
  channel: "C123",
  timestamp: "123456.000001",
  reaction: "100",
  text: "Hello Slack",
};
function gmailFixture(replyTo?: string) {
  const mail = {
    id: "mail1",
    threadId: "thread1",
    internalDate: String(Date.now()),
    labelIds: ["INBOX"],
    payload: {
      headers: [
        { name: "Subject", value: "Invoice" },
        { name: "From", value: "sender@example.invalid" },
        ...(replyTo ? [{ name: "Reply-To", value: replyTo }] : []),
        { name: "Message-ID", value: "<original@example.invalid>" },
      ],
      parts: [
        {
          mimeType: "text/plain",
          body: { data: Buffer.from("Original body").toString("base64url") },
        },
        {
          partId: "1",
          mimeType: "application/pdf",
          filename: "invoice.pdf",
          body: { attachmentId: "attachment1", size: 42 },
        },
      ],
    },
  };
  const fetcher = vi.fn(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input)),
        path = url.pathname.split("/users/me/")[1]!;
      expect(url.origin).toBe("https://gmail.googleapis.com");
      expect(url.toString()).not.toContain("fixture-secret");
      if (init?.method !== "GET")
        return Response.json({ id: "result1", threadId: "thread1" });
      if (path === "profile")
        return Response.json({ emailAddress: "owner@example.invalid" });
      if (path === "labels")
        return Response.json({
          labels: [{ id: "Label_1", name: "Invoices", type: "user" }],
        });
      if (path === "messages")
        return Response.json({
          messages:
            url.searchParams.get("q")?.startsWith("in:sent") ||
            url.searchParams.get("q") === "never-found"
              ? []
              : [{ id: "mail1" }],
        });
      if (path === "threads/thread1")
        return Response.json({ id: "thread1", messages: [{ id: "mail1" }] });
      if (path === "messages/mail1")
        return Response.json(
          url.searchParams.get("format") === "raw"
            ? {
                raw: Buffer.from(
                  "Subject: Original\r\n\r\nOriginal message",
                ).toString("base64url"),
              }
            : mail,
        );
      if (path === "messages/mail1/attachments/attachment1")
        return Response.json({
          size: 42,
          data: Buffer.from("PDF fixture").toString("base64url"),
        });
      throw new Error(`Unexpected fixture path ${path}`);
    },
  );
  return {
    fetcher,
    client: new GmailClient("fixture-secret", fetcher as typeof fetch),
  };
}
function sheetsFixture(sheetId = 7) {
  const fetcher = vi.fn(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input)),
        path = decodeURIComponent(url.pathname);
      expect(url.origin).toBe("https://sheets.googleapis.com");
      expect(url.toString()).not.toContain("fixture-secret");
      if ((init?.method || "GET") !== "GET")
        return Response.json({
          spreadsheetId: "sheet1",
          replies: [],
          updates: { updatedRows: 1 },
        });
      if (path === "/v4/spreadsheets/sheet1")
        return Response.json({
          spreadsheetId: "sheet1",
          sheets: [
            {
              properties: {
                sheetId,
                title: "Orders",
                gridProperties: { rowCount: 100, columnCount: 2 },
              },
            },
          ],
        });
      if (path.includes("/values/"))
        return Response.json({
          values: path.endsWith("!1:1")
            ? [["Name", "Email"]]
            : [
                ["Name", "Email"],
                ["Ada", "ada@example.invalid"],
              ],
        });
      throw new Error(`Unexpected fixture path ${path}`);
    },
  );
  return {
    fetcher,
    api: new ProviderApi(
      "google-sheets",
      "fixture-secret",
      undefined,
      fetcher as typeof fetch,
    ),
  };
}
afterEach(() => vi.unstubAllGlobals());
describe("shared action contracts", () => {
  it("defines unique runnable events and required configuration for each app", () => {
    for (const [app, events] of Object.entries(ACTION_CATALOG)) {
      expect(new Set(events.map((event) => event.value)).size).toBe(
        events.length,
      );
      for (const event of events) {
        const metadata =
          isBusiness(app) ||
          (isTokenApp(app) &&
            ![
              "github",
              "linear",
              "todoist",
              "telegram",
              "discord",
              "notion",
            ].includes(app))
            ? {
                event: event.value,
                connectionId,
                ...Object.fromEntries(
                  event.fields.map((f) => [
                    f.key,
                    (
                      {
                        email: "test@example.invalid",
                        url: "https://example.com/media",
                        vector: "[1,2]",
                        phone: "14155550100",
                        json: '{"name":"test"}',
                        row: "[1,2]",
                      } as Record<string, string>
                    )[f.key] ?? "example",
                  ]),
                ),
              }
            : [
                  "flow-control",
                  "google-drive",
                  "google-calendar",
                  "google-docs",
                  "google-forms",
                  "notion",
                  "json-tools",
                  "csv-tools",
                  "data-store",
                ].includes(app)
              ? {
                  ...([
                    "google-drive",
                    "notion",
                    "google-calendar",
                    "google-docs",
                    "google-forms",
                  ].includes(app)
                    ? { connectionId }
                    : {}),
                  event: event.value,
                  ...Object.fromEntries(
                    event.fields.map((field) => [
                      field.key,
                      (
                        {
                          start: "2027-01-01T10:00:00Z",
                          end: "2027-01-01T11:00:00Z",
                          size: "5",
                          attempts: "2",
                          items: "[1,2]",
                          operator: "equals",
                          unit: "minutes",
                          time: "2020-01-01T00:00:00Z",
                          pageId: connectionId,
                          parentId: connectionId,
                          properties: '{"title":{"title":[]}}',
                          parentType: "page_id",
                          encoding: "utf8",
                          mimeType: "text/plain",
                          namespace: "fixture",
                          sourceId: connectionId,
                          ttlMinutes: "30",
                          key: "key",
                          amount: "1",
                          value: "1",
                          input: "{}",
                        } as Record<string, string>
                      )[field.key] ?? "example",
                    ]),
                  ),
                }
              : ["github", "linear", "todoist", "discord", "telegram"].includes(
                    app,
                  )
                ? {
                    connectionId,
                    event: event.value,
                    ...Object.fromEntries(
                      event.fields.map((field) => [
                        field.key,
                        (
                          {
                            repository: "owner/repo",
                            number: "7",
                            chatId: "123",
                          } as Record<string, string>
                        )[field.key] ?? "example",
                      ]),
                    ),
                  }
                : {
                    ...base,
                    event: event.value,
                    value: event.value === "boolean" ? "true" : "1",
                    zone: "Asia/Kolkata",
                    places: "2",
                    date: "2026-12-12",
                    end: "2026-12-13",
                    amount: "1",
                    pattern: "H",
                    find: "H",
                    items: "1",
                    other: "2",
                    target: "2",
                    limit: "1",
                    left: "2",
                    right: "1",
                    ...(event.value === "append_rows"
                      ? { values: '[["Ada","ada@example.invalid"]]' }
                      : {}),
                  };
        expect(actionConfigurationErrors(app, metadata)).toEqual([]);
        for (const field of event.fields.filter((field) => field.required))
          expect(
            actionConfigurationErrors(app, {
              ...metadata,
              ...(field.key === "messageId" ? { threadId: "" } : {}),
              [field.key]: "",
            }).length,
          ).toBeGreaterThan(0);
      }
    }
  });
  it("rejects unknown events, absent labels, invalid rows, and incomplete properties", () => {
    expect(
      actionConfigurationErrors("gmail", { ...base, event: "fake" }),
    ).toContain("Choose an action event.");
    expect(
      actionConfigurationErrors("gmail", {
        ...base,
        event: "add_label",
        labelIds: "[]",
      }),
    ).toContain("Choose at least one valid label.");
    expect(
      actionConfigurationErrors("google-sheets", {
        ...base,
        event: "update_row",
        row: "0",
      }),
    ).toContain("Row must be a positive row number.");
    expect(
      actionConfigurationErrors("google-sheets", {
        ...base,
        event: "change_sheet_properties",
        frozenRows: "",
      }),
    ).toContain("Set at least one sheet property.");
    expect(
      actionConfigurationErrors("gmail", {
        ...base,
        event: "send_email",
        to: "",
        cc: "",
        bcc: "",
      }),
    ).toContain("Enter at least one recipient.");
  });
  it("keeps read-only Gmail grants separate from mutation permissions", () => {
    expect(
      missingScopes(
        ["https://www.googleapis.com/auth/gmail.readonly"],
        ["https://www.googleapis.com/auth/gmail.modify"],
      ),
    ).toHaveLength(1);
    expect(
      missingScopes(
        ["https://mail.google.com/"],
        ["https://www.googleapis.com/auth/gmail.modify"],
      ),
    ).toHaveLength(0);
  });
  it("continues validating old Slack and Sheets snapshots without an explicit event", () => {
    expect(
      actionConfigurationErrors("slack", {
        connectionId,
        channel: "C123",
        text: "Hello",
      }),
    ).toEqual([]);
    expect(
      actionConfigurationErrors("google-sheets", {
        connectionId,
        spreadsheetId: "sheet1",
        range: "'Orders'!A:Z",
        values: '["Ada"]',
      }),
    ).toEqual([]);
  });
});
describe("Gmail action execution", () => {
  it("accepts a quoted display name containing a comma in Reply-To", async () => {
    const { client, fetcher } = gmailFixture(
      '"Doe, Jane" <jane@example.invalid>',
    );
    await executeGmailAction(
      client,
      { ...base, event: "create_draft_reply", to: "" },
      "quoted-reply",
    );
    const [, request] = fetcher.mock.calls.find(
      ([, init]) => init?.method === "POST",
    )!;
    const body = JSON.parse(String(request?.body));
    expect(Buffer.from(body.message.raw, "base64url").toString()).toContain(
      "To: jane@example.invalid\r\n",
    );
  });
  it("keeps quoted recipient lists separate and rejects invalid mailboxes", async () => {
    const { client, fetcher } = gmailFixture();
    await executeGmailAction(
      client,
      {
        ...base,
        event: "create_draft",
        to: '"Doe, Jane" <jane@example.invalid>, <other@example.invalid>',
        cc: '"Support; Team" <support@example.invalid>',
      },
      "quoted-recipients",
    );
    const [, request] = fetcher.mock.calls.find(
      ([, init]) => init?.method === "POST",
    )!;
    const body = JSON.parse(String(request?.body));
    const mime = Buffer.from(body.message.raw, "base64url").toString();
    expect(mime).toContain(
      "To: jane@example.invalid, other@example.invalid\r\n",
    );
    expect(mime).toContain("Cc: support@example.invalid\r\n");
    await expect(
      executeGmailAction(
        client,
        { ...base, event: "create_draft", to: "not-an-address" },
        "invalid-recipient",
      ),
    ).rejects.toThrow("Enter valid email recipients");
  });
  it.each(["create_draft_reply", "reply_to_email"])(
    "%s accepts a bracketed Reply-To without a display name",
    async (event) => {
      const { client, fetcher } = gmailFixture("<support@example.invalid>");
      await executeGmailAction(
        client,
        { ...base, event, to: "" },
        "bracketed-reply",
      );
      const [, request] = fetcher.mock.calls.find(
        ([, init]) => init?.method === "POST",
      )!;
      const body = JSON.parse(String(request?.body));
      expect(
        Buffer.from((body.message ?? body).raw, "base64url").toString(),
      ).toContain("To: support@example.invalid\r\n");
    },
  );
  it("rejects injected headers in a bracketed Reply-To before creating a draft", async () => {
    const { client, fetcher } = gmailFixture(
      "<support@example.invalid>\r\nBcc: other@example.invalid",
    );
    await expect(
      executeGmailAction(
        client,
        { ...base, event: "create_draft_reply", to: "" },
        "injected-reply",
      ),
    ).rejects.toThrow("Email headers cannot contain line breaks");
    expect(fetcher.mock.calls.some(([, init]) => init?.method === "POST")).toBe(
      false,
    );
  });
  it.each(["reply_to_email", "create_draft_reply"])(
    "%s replies to the selected message in its own conversation",
    async (event) => {
      const { client, fetcher } = gmailFixture();
      await executeGmailAction(
        client,
        { ...base, event, threadId: "wrong-thread" },
        "reply-key",
      );
      expect(
        fetcher.mock.calls.some(([input]) =>
          String(input).includes("/threads/"),
        ),
      ).toBe(false);
      const [, request] = fetcher.mock.calls.find(
        ([, init]) => init?.method === "POST",
      )!;
      const body = JSON.parse(String(request?.body));
      const message = body.message ?? body;
      expect(message.threadId).toBe("thread1");
      expect(Buffer.from(message.raw, "base64url").toString()).toContain(
        "In-Reply-To: <original@example.invalid>",
      );
    },
  );
  it("preserves saved replies configured with a conversation ID", async () => {
    const { client, fetcher } = gmailFixture();
    const { messageId: _messageId, ...metadata } = base;
    expect(
      actionConfigurationErrors("gmail", {
        ...metadata,
        event: "reply_to_email",
        threadId: "{steps.1.threadId}",
      }),
    ).toEqual([]);
    expect(
      actionConfigurationErrors("gmail", {
        ...metadata,
        event: "reply_to_email",
      }),
    ).toEqual([]);
    await executeGmailAction(
      client,
      { ...metadata, event: "reply_to_email" },
      "legacy-reply",
    );
    expect(
      fetcher.mock.calls.some(([input]) =>
        String(input).includes("/threads/thread1"),
      ),
    ).toBe(true);
  });
  it.each(GMAIL_ACTIONS.map((event) => event.value))(
    "executes %s against the Gmail API",
    async (event) => {
      const { client, fetcher } = gmailFixture();
      const output = await executeGmailAction(
        client,
        {
          ...base,
          event,
          ...(event === "find_or_send" ? { query: "never-found" } : {}),
        },
        "durable-step-key",
      );
      expect(output).toBeTruthy();
      expect(JSON.stringify(output)).not.toContain("fixture-secret");
      if (GMAIL_ACTIONS.find((item) => item.value === event)?.readOnly)
        expect(
          fetcher.mock.calls.every(([, init]) => init?.method === "GET"),
        ).toBe(true);
      else
        expect(
          fetcher.mock.calls.some(([, init]) => init?.method === "POST"),
        ).toBe(true);
    },
  );
  it("archives by removing INBOX and deletes by moving to Trash", async () => {
    const { client, fetcher } = gmailFixture();
    await executeGmailAction(
      client,
      { ...base, event: "archive_email" },
      "key",
    );
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).toEqual({
      removeLabelIds: ["INBOX"],
    });
    await executeGmailAction(client, { ...base, event: "delete_email" }, "key");
    expect(String(fetcher.mock.calls[1]![0])).toContain("/trash");
    expect(
      fetcher.mock.calls.every(([, init]) => init?.method !== "DELETE"),
    ).toBe(true);
  });
  it("forms MIME with the connected sender and stable Message-ID, and rejects header injection", async () => {
    const { client, fetcher } = gmailFixture();
    await executeGmailAction(
      client,
      { ...base, event: "send_email", fromName: "A sender" },
      "stable-key",
    );
    const request = fetcher.mock.calls.find(([url]) =>
      String(url).includes("/messages/send"),
    )!;
    const mime = Buffer.from(
      JSON.parse(String(request[1]?.body)).raw,
      "base64url",
    ).toString("utf8");
    expect(mime).toContain("<owner@example.invalid>");
    expect(mime).toMatch(/Message-ID: <[a-f0-9]{64}@flowforge.local>/);
    const before = fetcher.mock.calls.length;
    await expect(
      executeGmailAction(
        client,
        {
          ...base,
          event: "send_email",
          to: "safe@example.invalid\r\nBcc: hidden@example.invalid",
        },
        "key",
      ),
    ).rejects.toThrow("line breaks");
    expect(
      fetcher.mock.calls
        .slice(before)
        .every(([, init]) => init?.method === "GET"),
    ).toBe(true);
  });
  it("does not send when Find or Send already found matching mail", async () => {
    const { client, fetcher } = gmailFixture();
    expect(
      await executeGmailAction(
        client,
        { ...base, event: "find_or_send" },
        "key",
      ),
    ).toMatchObject({ found: true });
    expect(fetcher.mock.calls.every(([, init]) => init?.method === "GET")).toBe(
      true,
    );
  });
  it("marks a network failure during a write as uncertain", async () => {
    const client = new GmailClient(
      "secret",
      vi.fn().mockRejectedValue(new Error("private transport diagnostic")),
    );
    await expect(
      executeGmailAction(client, { ...base, event: "archive_email" }, "key"),
    ).rejects.toMatchObject({ code: "GMAIL_WRITE_UNCERTAIN" });
  });
});
describe("Google Sheets action execution", () => {
  it.each([1_014_285_357, 2_147_483_647])(
    "reads a worksheet with a large valid ID: %s",
    async (sheetId) => {
      const { api, fetcher } = sheetsFixture(sheetId);
      const result = await executeSheetsAction(api, {
        ...base,
        sheetId: String(sheetId),
        event: "get_range",
        a1Range: "A2:A501",
      });
      expect("values" in result && result.values).toBeTruthy();
      expect(
        fetcher.mock.calls.some(([url]) =>
          decodeURIComponent(String(url)).includes("'Orders'!A2:A501"),
        ),
      ).toBe(true);
    },
  );
  it("preserves a large worksheet ID in sheet property updates", async () => {
    const { api, fetcher } = sheetsFixture(1_014_285_357);
    await executeSheetsAction(api, {
      ...base,
      sheetId: "1014285357",
      event: "rename_sheet",
      title: "Reviewed",
    });
    const write = fetcher.mock.calls.find(
      ([, init]) => init?.method === "POST",
    );
    expect(
      JSON.parse(String(write![1]!.body)).requests[0].updateSheetProperties
        .properties,
    ).toMatchObject({ sheetId: 1_014_285_357, title: "Reviewed" });
  });
  it.each(["-1", "1.5", "2147483648"])(
    "rejects an invalid worksheet ID before calling Google: %s",
    async (sheetId) => {
      const { api, fetcher } = sheetsFixture();
      await expect(
        executeSheetsAction(api, { ...base, sheetId, event: "get_range" }),
      ).rejects.toThrow();
      expect(fetcher).not.toHaveBeenCalled();
    },
  );
  it("retains the row-number limit independently of worksheet IDs", async () => {
    const { api } = sheetsFixture(1_014_285_357);
    await expect(
      executeSheetsAction(api, {
        ...base,
        sheetId: "1014285357",
        event: "get_row",
        row: "1000001",
      }),
    ).rejects.toThrow();
  });
  it.each(SHEETS_ACTIONS.map((event) => event.value))(
    "executes %s against the Sheets API",
    async (event) => {
      const { api, fetcher } = sheetsFixture();
      const output = await executeSheetsAction(
        api,
        {
          ...base,
          event,
          ...(event === "append_rows"
            ? { values: '[["Ada","ada@example.invalid"]]' }
            : {}),
        },
        "durable-key",
      );
      expect(output).toBeTruthy();
      if (SHEETS_ACTIONS.find((item) => item.value === event)?.readOnly)
        expect(
          fetcher.mock.calls.every(([, init]) => init?.method === "GET"),
        ).toBe(true);
      else
        expect(
          fetcher.mock.calls.some(([, init]) => init?.method !== "GET"),
        ).toBe(true);
    },
  );
  it("inserts a top row and writes its cells in one atomic batch", async () => {
    const { api, fetcher } = sheetsFixture();
    await executeSheetsAction(api, { ...base, event: "prepend_row" });
    const writes = fetcher.mock.calls.filter(
      ([, init]) => init?.method === "POST",
    );
    expect(writes).toHaveLength(1);
    expect(JSON.parse(String(writes[0]![1]?.body)).requests).toMatchObject([
      { insertDimension: { range: { startIndex: 1, endIndex: 2 } } },
      { updateCells: { start: { rowIndex: 1 } } },
    ]);
  });
  it("rejects changed column mappings before writing cells", async () => {
    const { api, fetcher } = sheetsFixture();
    await expect(
      executeSheetsAction(api, {
        ...base,
        event: "append_row",
        columnHeaders: '["Email","Name"]',
      }),
    ).rejects.toMatchObject({ code: "SHEET_COLUMNS_CHANGED" });
    expect(fetcher.mock.calls.every(([, init]) => init?.method === "GET")).toBe(
      true,
    );
  });
  it("escapes worksheet titles and refuses cross-worksheet range injection", () => {
    expect(sheetRange("O'Brien", "A1:B10")).toBe("'O''Brien'!A1:B10");
    expect(() => sheetRange("Orders", "Other!A1:B10")).toThrow();
  });
  it("keeps transport failures safe and marks writes as uncertain", async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error("private diagnostic"));
    const api = new ProviderApi("google-sheets", "secret", undefined, fetcher);
    await expect(api.request("spreadsheets", "POST", {})).rejects.toMatchObject(
      { code: "PROVIDER_WRITE_UNCERTAIN" },
    );
    await expect(api.request("spreadsheets/example")).rejects.toMatchObject({
      code: "PROVIDER_UNAVAILABLE",
    });
  });
});
describe("Slack action execution", () => {
  it.each(SLACK_ACTIONS.map((event) => event.value))(
    "executes %s against the correct Slack method",
    async (event) => {
      const fetcher = vi
        .fn()
        .mockResolvedValue(
          Response.json(
            event === "workspace"
              ? { ok: true, team: "Fixture", team_id: "T1", user_id: "U1" }
              : { ok: true, channel: "C123", ts: "123456.000001" },
          ),
        );
      const output = await executeSlackAction(
        new ProviderApi("slack", "secret", undefined, fetcher),
        { ...base, event },
        "durable-key",
      );
      if (event === "workspace") {
        expect(output).toEqual({
          team: "Fixture",
          team_id: "T1",
          user_id: "U1",
        });
        expect(String(fetcher.mock.calls[0]![0])).toContain("auth.test");
        return;
      }
      expect("ok" in output && output.ok).toBe(true);
      expect(fetcher).toHaveBeenCalledTimes(1);
      const body = JSON.parse(String(fetcher.mock.calls[0]![1].body));
      expect(body.channel).toBe("C123");
      if (event === "reply_thread") expect(body.thread_ts).toBe(base.timestamp);
    },
  );
  it("treats an already-present reaction as successful", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        Response.json({ ok: false, error: "already_reacted" }),
      );
    await expect(
      executeSlackAction(
        new ProviderApi("slack", "secret", undefined, fetcher),
        { ...base, event: "add_reaction" },
        "key",
      ),
    ).resolves.toMatchObject({ alreadyApplied: true });
  });
});
