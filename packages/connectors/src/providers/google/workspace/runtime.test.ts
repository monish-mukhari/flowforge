import { afterEach, it, expect, vi } from "vitest";
import { integrationRuntimeFor } from "../../../runtime";
import { oauthService } from "../../../credentials";
const fetcher = vi.fn();
const times = { start: "2027-05-01T12:00:00Z", end: "2027-05-01T13:00:00Z" };
function run(key: string, event: string, fields: Record<string, string> = {}) {
  vi.stubGlobal("fetch", fetcher);
  return integrationRuntimeFor("google-" + key)!.execute({
    metadata: {
      event,
      connectionId: "00000000-0000-4000-8000-000000000001",
      ...fields,
    },
    token: "fixture",
    idempotencyKey: "fixture",
  });
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
it("uses scoped Google OAuth and carries calendar pagination", async () => {
  expect(oauthService("google-calendar")!.scopes([], [])).toContain(
    "https://www.googleapis.com/auth/calendar.events",
  );
  fetcher.mockResolvedValueOnce(
    Response.json({ items: [], nextPageToken: "second" }),
  );
  expect(
    await run("calendar", "list_events", { ...times, pageToken: "a&b" }),
  ).toMatchObject({ nextPageToken: "second" });
  const url = new URL(fetcher.mock.calls[0]![0]);
  expect(url.pathname).toBe("/calendar/v3/calendars/primary/events");
  expect(url.searchParams.get("pageToken")).toBe("a&b");
  await expect(
    run("calendar", "create_event", { ...times, end: times.start, title: "x" }),
  ).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("uses a single Docs batch update and stops on uncertain writes", async () => {
  fetcher.mockResolvedValueOnce(Response.json({ documentId: "doc" }));
  await run("docs", "append_text", { documentId: "doc", text: "hello" });
  expect(
    JSON.parse(fetcher.mock.calls[0]![1].body).requests[0].insertText.text,
  ).toBe("hello");
  fetcher.mockRejectedValueOnce(new Error("fixture"));
  await expect(
    run("docs", "create_document", { title: "Test" }),
  ).rejects.toMatchObject({ code: "PROVIDER_WRITE_UNCERTAIN" });
});
it("keeps form reads on the provider and reports missing grants", async () => {
  fetcher.mockResolvedValueOnce(Response.json({ error: {} }, { status: 403 }));
  await expect(
    run("forms", "list_responses", { formId: "form" }),
  ).rejects.toMatchObject({ code: "CONNECTION_PERMISSIONS_REQUIRED" });
  expect(String(fetcher.mock.calls[0]![0])).toContain(
    "forms.googleapis.com/v1/forms/form/responses",
  );
  await expect(
    run("forms", "get_response", { formId: "form", responseId: ".." }),
  ).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(1);
});
