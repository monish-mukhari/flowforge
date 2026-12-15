# Document and data actions

Notion, Google Drive, JSON, CSV and Data Store are available in the action chooser.
They use the existing Setup → Configure → Test flow, data mapping, immutable
connector version 1 snapshots, and worker execution. These additions provide
actions; use an existing webhook, schedule, Gmail or Sheets trigger to start a run.

## Notion

Create an internal integration in Notion and save its integration token in
**Connections → Notion** or the builder's account picker. Grant Read content for
reads, Insert content for creation and Update content for changes. Share the
relevant pages or data sources with the integration. Testing the connection calls
`GET /v1/users/me` without creating or changing a page.

The actions are **Create page**, **Get page** and **Update page properties**.
Creation accepts a parent page ID or data source ID. Supply IDs rather than URLs.
For a page parent, use its `title` property; for a data source, match that data
source's property names and types. For example:

```json
{ "Name": { "title": [{ "text": { "content": "{customer.name}" } }] } }
```

Properties are a JSON object. Mapped strings inside that object are escaped
before the request, preserving quotes and newlines. A complete mapped object is
also accepted. Input properties are limited to 32,000 characters; normalized
outputs are limited to 64,000 characters. Outputs include `pageId`, `url`,
`properties` and `archived`. Get page reads properties, not body blocks. The
adapter pins `Notion-Version: 2025-09-03`; changing that contract requires a new
connector runtime version. Create/update tests perform real writes after the
existing confirmation. An uncertain write must be checked in Notion before retry.

References: [page creation](https://developers.notion.com/reference/post-page),
[property updates](https://developers.notion.com/reference/patch-page),
[API versioning](https://developers.notion.com/reference/versioning).

## Google Drive

Enable the Drive API in the Google Cloud project used by FlowForge. Reuse
`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and register the exact callback:

```text
https://<your-app-origin>/api/v1/connections/oauth/google-drive/callback
```

Connect Google Drive separately from Gmail and Sheets. Google identity, PKCE,
encrypted storage, reconnect identity matching, refresh locking and revocation use
the shared Google implementation. No new environment variables are required.

Read actions request `drive.readonly`; upload requests `drive.file`, alongside
`openid email`. Reconnecting preserves already granted Drive scopes. A connection
test reads Google account identity without writing files. Google classifies broad
Drive read access as restricted; complete applicable consent verification before
public customer access. The narrower `drive.file` grant permits uploads and access
to files/folders made available to the app, not arbitrary existing folders.

- **Find files** accepts an optional Drive search query and page token. It excludes
  trashed files and returns up to 100 `items` plus `nextPageToken`. Map that token
  into another search to fetch another page; it does not fetch every page automatically.
- **Get file details** returns `fileId`, `name`, `mimeType`, `size`, `url` and `parents`.
- **Upload file** accepts UTF-8 text or padded Base64, a name, optional MIME type
  and optional app-accessible folder ID. Blank content creates an empty file;
  blank folder uses My Drive. Metadata and content are uploaded in one multipart
  request. Upload tests create a real file after confirmation.
- **Download file** returns `fileId`, Base64 `content`, `encoding` and byte `size`.
  This downloads stored binary files; native Google Docs/Sheets require export,
  which this action does not implement.

Upload and download content is limited to **32 KiB** to keep encoded content
within step output limits. JSON provider responses are bounded to 2 MiB before
normalization; final metadata/search output is bounded to 64,000 characters.
There is no attachment-fetching action for Gmail in this release, so an incoming
attachment's metadata alone cannot supply file bytes to Upload file. Map actual
text or Base64 content from a trigger or previous step. Drive does not provide
exactly-once file creation here; inspect Drive before replaying an uncertain write.

References: [permissions](https://developers.google.com/workspace/drive/api/guides/api-specific-auth),
[uploads](https://developers.google.com/workspace/drive/api/guides/manage-uploads),
[downloads](https://developers.google.com/workspace/drive/api/guides/manage-downloads).

## JSON and CSV

These actions require no account. JSON **Parse JSON** returns the parsed value in
`value`; **Serialize JSON** returns JSON in `text`. A complete reference such as
`{steps.0.value}` preserves objects, arrays, booleans, numbers and null. Serialize
also preserves a complete mapped string as a JSON string. Parsing mapped JSON
text decodes that text. Literal JSON can contain scalar references inside strings;
the parser renders those after decoding JSON so quotation marks stay valid.

CSV **Parse CSV** treats the first row as headers and returns `items` and `count`.
It accepts UTF-8 BOM, CRLF/LF, quoted commas, escaped double quotes and quoted
newlines. Duplicate, blank and reserved headers, malformed quoting and inconsistent
row lengths fail explicitly. Cells remain strings. **Create CSV** accepts a mapped
list or JSON array of records, uses the union of their keys as columns, and returns
`text` and `count`. Missing/null cells become empty text; nested objects/arrays
must be converted first. Serialization preserves cell contents, including formulas.

Inputs and final outputs are limited to 64,000 characters. CSV supports at most
1,000 records and 100 columns. Empty record arrays produce empty CSV text.

## Data Store

Data Store needs a saved workflow but no external connection. Configure a store
name and key, then choose **Get value**, **Set value**, **Delete value** or
**Increment counter**. Values persist between runs and published versions of the
same workflow. Stores are isolated by workflow owner, workflow ID and store name.
The worker supplies owner/workflow IDs; they cannot be overridden in node fields.
Editors of a shared workflow can use its store through the existing workflow
test and publish permissions. They cannot reach another workflow's store by
choosing its name. Duplicated/imported workflows start with separate empty stores.

- Get returns `{found, value}`. Missing keys have `found: false, value: null`;
  stored JSON null has `found: true`.
- Set accepts JSON or a complete mapped value and returns `{value}`.
- Delete returns `{deleted}`.
- Increment accepts a finite signed amount, starts a missing counter at zero,
  and returns `{value}`. Existing non-number values cause an error.

Store names use up to 64 letters, digits, underscores or hyphens. Keys allow up
to 128 characters without control characters. JSON values allow 64,000
characters, with at most 1,000 keys across all store names in one workflow.
Values are application data, not an encrypted credentials vault; keep secrets in
Connections. Live tests use the workflow's actual store and require confirmation
for writes. A fresh test or replay creates a new step identity and can write again.

Writes serialize under a PostgreSQL workflow row lock. The write and its result
receipt commit together. Retrying the same step returns its original result;
it does not increment twice, delete a replacement value or overwrite a later
update. Changed inputs with the same identity fail explicitly. Receipts remain
for the workflow's lifetime to preserve retry safety. Deleting a workflow or its
owner cascades entries and receipts. No management dashboard or TTL is added.

## Install and verify

Deploy the committed `20261215010000_data_store` migration, seed the catalog, then
restart/rebuild the API, worker and web. Compose does migration and seeding on
startup. For a direct local setup, run against the intended local database:

```sh
npm run migrate:deploy --workspace=@repo/db
npm run seed --workspace=@repo/db
npm run generate --workspace=@repo/db
npm run verify
```

Provider tests use mocked requests and never write to external accounts.
The gated `packages/db/src/data-store.integration.test.ts` suite requires a
disposable migrated PostgreSQL database and `DATA_STORE_DB_TESTS=true`. It creates
temporary users/workflows and checks concurrency, idempotency, isolation, quotas,
rollback and cascade deletion. The Docker smoke CI job enables this suite.
