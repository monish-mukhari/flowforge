import { describe, expect, it } from "vitest";
import {
  atPath,
  pollHeaders,
  recordsFrom,
  triggerConfig,
  triggerEvent,
  webhookRecords,
} from "./triggers";
describe("webhook event contracts", () => {
  it("rejects non-UTF-8 bodies instead of silently corrupting raw payloads", () => {
    expect(() =>
      webhookRecords({
        config: { event: "catch_raw_hook" },
        method: "POST",
        body: Buffer.from([255]),
        headers: {},
        query: {},
      }),
    ).toThrow();
  });
  it("preserves legacy webhook and polling event choices", () => {
    expect(triggerEvent("webhook", {})).toBe("catch_hook");
    expect(triggerEvent("polling", {})).toBe("retrieve_poll");
    expect(triggerEvent("webhook", { event: "" })).toBe("");
    expect(() => triggerConfig("webhook", { event: "" })).toThrow();
    expect(() =>
      triggerConfig("webhook", { event: "retrieve_poll" }),
    ).toThrow();
  });
  it("extracts nested children across arrays into independent object records", () => {
    expect(
      recordsFrom(
        { data: [{ contact: { id: 1 } }, { contact: { id: 2 } }] },
        "data.contact",
      ),
    ).toEqual([{ id: 1 }, { id: 2 }]);
    expect(recordsFrom({ contact: { name: "Ada" } }, "contact")).toEqual([
      { name: "Ada" },
    ]);
    expect(recordsFrom({ items: [] }, "items")).toEqual([]);
  });
  it("rejects missing keys, primitive records, excessive fanout and reserved paths", () => {
    expect(() => recordsFrom({ data: 1 }, "missing")).toThrow();
    expect(() => recordsFrom([1, 2])).toThrow();
    expect(() => recordsFrom(Array.from({ length: 51 }, () => ({})))).toThrow(
      "50",
    );
    expect(() =>
      triggerConfig("webhook", { childKey: "__proto__.x" }),
    ).toThrow();
    expect(atPath({}, "toString")).toBeUndefined();
  });
  it("keeps raw bodies unparsed and removes sensitive request headers", () => {
    const records = webhookRecords({
      config: { event: "catch_raw_hook" },
      method: "PUT",
      body: "a=1&text=%7B",
      headers: {
        "content-type": "text/plain",
        authorization: "Bearer secret",
        cookie: "secret",
        "x-api-key": "secret",
        "x-source": "billing",
      },
      query: { page: "1" },
    });
    expect(records).toEqual([
      {
        rawBody: "a=1&text=%7B",
        method: "PUT",
        headers: { "content-type": "text/plain", "x-source": "billing" },
        query: { page: "1" },
      },
    ]);
    expect(JSON.stringify(records)).not.toContain("secret");
  });
  it("uses GET query data for parsed hooks and validates POST JSON", () => {
    expect(
      webhookRecords({
        config: {},
        method: "GET",
        body: "",
        headers: {},
        query: { id: "123" },
      }),
    ).toEqual([{ id: "123" }]);
    expect(() =>
      webhookRecords({
        config: {},
        method: "POST",
        body: "broken",
        headers: {},
        query: {},
      }),
    ).toThrow();
  });
  it("validates editable header rows and keeps credentials in saved accounts", () => {
    expect(
      pollHeaders(
        '[{"key":"Accept-Language","value":"en"},{"key":"","value":""}]',
      ),
    ).toEqual({ "Accept-Language": "en" });
    expect(() => pollHeaders('[{"key":"","value":"oops"}]')).toThrow("name");
    expect(() =>
      pollHeaders(
        '[{"key":"X-Name","value":"1"},{"key":"x-name","value":"2"}]',
      ),
    ).toThrow("unique");
    expect(() => pollHeaders('{"Authorization":"secret"}')).toThrow(
      "saved HTTP",
    );
    expect(() =>
      triggerConfig("polling", { url: "http://example.com" }),
    ).toThrow();
    expect(() =>
      triggerConfig("polling", { url: "https://user:pass@example.com" }),
    ).toThrow();
    expect(() =>
      triggerConfig("polling", {
        url: "https://example.com",
        intervalSeconds: 1,
      }),
    ).toThrow();
  });
});
