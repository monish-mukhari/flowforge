import { describe, expect, it } from "vitest";
import {
  connectorContract,
  connectorRegistry,
} from "../src/connectors/registry";

describe("versioned connector registry", () => {
  it("publishes unique v1 contracts for the supported actions", () => {
    expect(
      connectorRegistry
        .filter((item) => !item.triggerOnly)
        .map(({ key, version }) => `${key}@${version}`),
    ).toEqual([
      "gmail@1",
      "ai@1",
      "email@1",
      "solana@1",
      "http@1",
      "slack@1",
      "google-sheets@1",
      "google-drive@1",
      "google-calendar@1",
      "google-docs@1",
      "google-forms@1",
      "outlook@1",
      "excel@1",
      "teams@1",
      "onedrive@1",
      "airtable@1",
      "asana@1",
      "clickup@1",
      "gitlab@1",
      "dropbox@1",
      "calendly@1",
      "stripe@1",
      "hubspot@1",
      "wordpress@1",
      "jira@1",
      "mailchimp@1",
      "razorpay@1",
      "whatsapp@1",
      "supabase@1",
      "trello@1",
      "shopify@1",
      "woocommerce@1",
      "flow-control@1",
      "edit-fields@1",
      "documents@1",
      "text-tools@1",
      "date-time@1",
      "math@1",
      "crypto@1",
      "sort@1",
      "limit@1",
      "remove-duplicates@1",
      "filter-list@1",
      "summarize@1",
      "aggregate@1",
      "compare-lists@1",
      "json-tools@1",
      "csv-tools@1",
      "data-store@1",
      "github@1",
      "linear@1",
      "todoist@1",
      "telegram@1",
      "discord@1",
      "notion@1",
      "anthropic@1",
      "groq@1",
      "mistral@1",
      "ollama@1",
      "openrouter@1",
      "elevenlabs@1",
      "deepgram@1",
      "pinecone@1",
      "qdrant@1",
      "postgresql@1",
      "mysql@1",
    ]);
  });

  it("supports Gmail actions separately from SMTP sending", () => {
    expect(connectorContract("gmail")?.authType).toBe("OAUTH2");
    expect(
      connectorContract("gmail")!.schema.safeParse({
        connectionId: crypto.randomUUID(),
        event: "add_label",
        labelIds: "INBOX",
        messageId: "mail1",
      }).success,
    ).toBe(true);
  });

  it("validates connection-bound Slack and Sheets configuration", () => {
    expect(
      connectorContract("slack")!.schema.safeParse({
        channel: "C1",
        text: "hello",
      }).success,
    ).toBe(false);
    expect(
      connectorContract("google-sheets")!.schema.safeParse({
        connectionId: crypto.randomUUID(),
        spreadsheetId: "sheet",
        range: "A:Z",
        values: "[]",
      }).success,
    ).toBe(true);
  });
});
