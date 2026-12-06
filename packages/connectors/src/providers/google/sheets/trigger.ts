import { ProviderActionError } from "../../../shared/http-client";
import { ProviderApi } from "../../../shared/http-client";
import { createHash } from "node:crypto";
import { z } from "zod";
import { sheetProperties } from "./execute";
import { sheetsTriggerSchema } from "./trigger-definition";
export type SheetRecord = { identity: string; data: Record<string, unknown> };
export type SheetsCheckpoint = {
  revision: number;
  entries: Record<string, string>;
  pending?: SheetRecord[] | null;
};
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
async function sheetRecords(
  token: string,
  raw: unknown,
  signal?: AbortSignal,
): Promise<SheetRecord[]> {
  const config = sheetsTriggerSchema.parse(raw),
    api = new ProviderApi("google-sheets", token, signal);
  if (config.event === "new_spreadsheet") {
    const records: SheetRecord[] = [];
    let pageToken = "";
    for (let page = 0; page < 20; page++) {
      const url = new URL("https://www.googleapis.com/drive/v3/files");
      url.search = new URLSearchParams({
        q: "mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false",
        fields: "nextPageToken,files(id,name)",
        pageSize: "100",
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
        ...(pageToken ? { pageToken } : {}),
      }).toString();
      let response: Response;
      try {
        response = await fetch(url, {
          redirect: "error",
          headers: { authorization: `Bearer ${token}` },
          signal: signal
            ? AbortSignal.any([signal, AbortSignal.timeout(10000)])
            : AbortSignal.timeout(10000),
        });
      } catch {
        throw new ProviderActionError(
          "Google Drive could not be reached. The saved checkpoint has not advanced.",
        );
      }
      if (!response.ok)
        throw new ProviderActionError(
          "Could not list spreadsheets. Check Google Drive API access and reconnect the account.",
        );
      const data = z
        .object({
          files: z
            .array(z.object({ id: z.string(), name: z.string() }))
            .default([]),
          nextPageToken: z.string().optional(),
        })
        .parse(await response.json());
      records.push(
        ...data.files.map((item) => ({
          identity: item.id,
          data: {
            spreadsheetId: item.id,
            title: item.name,
            event: config.event,
          },
        })),
      );
      if (!data.nextPageToken) return records;
      pageToken = data.nextPageToken;
    }
    throw new ProviderActionError(
      "More than 2,000 spreadsheets were found. This trigger cannot establish a complete baseline.",
    );
  }
  const properties = await sheetProperties(api, config.spreadsheetId!);
  if (config.event === "new_worksheet")
    return properties.sheets.map((item) => ({
      identity: String(item.properties.sheetId),
      data: {
        spreadsheetId: config.spreadsheetId,
        sheetId: String(item.properties.sheetId),
        title: item.properties.title,
        event: config.event,
      },
    }));
  const sheet = properties.sheets.find(
    (item) => String(item.properties.sheetId) === config.sheetId,
  )?.properties;
  if (!sheet)
    throw new ProviderActionError(
      "The selected worksheet no longer exists. Refresh the configuration.",
    );
  const range = `'${sheet.title.replace(/'/g, "''")}'!A1:ZZ10001`;
  const data = await api.request(
    `spreadsheets/${config.spreadsheetId}/values/${encodeURIComponent(range)}`,
  );
  const values = z
    .array(z.array(z.union([z.string(), z.number(), z.boolean()])))
    .parse(data.values ?? []);
  if (values.length > 10000)
    throw new ProviderActionError(
      "This trigger supports up to 9,999 data rows. Select a smaller worksheet; the checkpoint has not advanced.",
    );
  const headers = values[0] ?? [];
  return values.slice(1).flatMap((row, index) =>
    row.some((cell) => String(cell).trim())
      ? [
          {
            identity: String(index + 2),
            data: {
              spreadsheetId: config.spreadsheetId,
              sheetId: config.sheetId,
              row: index + 2,
              values: row,
              headers,
              columns: Object.fromEntries(
                headers.map((header, offset) => [
                  String(header || `Column ${offset + 1}`),
                  row[offset] ?? "",
                ]),
              ),
              event: config.event,
            },
          },
        ]
      : [],
  );
}
function recordHash(record: SheetRecord, watchColumn?: string) {
  return digest(
    record.data.values
      ? watchColumn
        ? ((record.data.values as unknown[])[Number(watchColumn)] ?? "")
        : record.data.values
      : record.identity,
  );
}
export async function sheetsPreview(
  token: string,
  configuration: unknown,
  signal?: AbortSignal,
) {
  return (await sheetRecords(token, configuration, signal)).slice(-10);
}
export async function sheetsBaseline(
  token: string,
  raw: unknown,
  signal?: AbortSignal,
): Promise<SheetsCheckpoint> {
  const configuration = sheetsTriggerSchema.parse(raw),
    records = await sheetRecords(token, configuration, signal);
  return {
    revision: 0,
    entries: Object.fromEntries(
      records.map((record) => [
        record.identity,
        recordHash(record, configuration.watchColumn),
      ]),
    ),
    pending: null,
  };
}
export async function sheetsDelta(
  token: string,
  raw: unknown,
  state: SheetsCheckpoint,
  signal?: AbortSignal,
): Promise<{ records: SheetRecord[]; checkpoint: SheetsCheckpoint }> {
  if (state.pending?.length)
    return {
      records: state.pending.slice(0, 25),
      checkpoint: { ...state, pending: state.pending.slice(25) },
    };
  const configuration = sheetsTriggerSchema.parse(raw),
    records = await sheetRecords(token, configuration, signal),
    revision = state.revision + 1;
  const entries = Object.fromEntries(
    records.map((record) => [
      record.identity,
      recordHash(record, configuration.watchColumn),
    ]),
  );
  const highestRow = Math.max(
    1,
    ...Object.keys(state.entries).map(Number).filter(Number.isFinite),
  );
  const changed = records
    .filter((record) => {
      const before = state.entries[record.identity];
      if (configuration.event === "updated_row")
        return before !== undefined && before !== entries[record.identity];
      if (configuration.event === "new_or_updated_row")
        return before !== entries[record.identity];
      if (configuration.event === "new_row")
        return Number(record.identity) > highestRow;
      return before === undefined;
    })
    .map((record) => ({
      ...record,
      identity: `${revision}:${record.identity}`,
    }));
  return {
    records: changed.slice(0, 25),
    checkpoint: { revision, entries, pending: changed.slice(25) },
  };
}
