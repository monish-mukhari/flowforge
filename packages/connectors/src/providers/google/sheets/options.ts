import { z } from "zod";
import {
  ConnectorOptionsError as HttpError,
  unsupportedResource,
  optionRequest,
  type ConnectionOptionsQuery,
} from "../../../shared/options";
import { ProviderApi, ProviderActionError } from "../../../shared/http-client";
import { sheetProperties, sheetRange } from "./execute";
export async function sheetsOptions(
  token: string,
  query: ConnectionOptionsQuery,
) {
  const provider = "google-sheets";
  if (
    provider === "google-sheets" &&
    ["sheet-tabs", "columns", "rows"].includes(query.resource)
  ) {
    if (!query.spreadsheetId)
      throw new HttpError(
        400,
        "SPREADSHEET_REQUIRED",
        "Choose a spreadsheet first",
      );
    try {
      const api = new ProviderApi("google-sheets", token);
      const spreadsheet = await sheetProperties(api, query.spreadsheetId);
      if (query.resource === "sheet-tabs")
        return {
          options: spreadsheet.sheets.map((item) => ({
            value: String(item.properties.sheetId),
            label: item.properties.title,
          })),
          nextCursor: null,
        };
      const worksheet = spreadsheet.sheets.find(
        (item) => String(item.properties.sheetId) === query.sheetId,
      )?.properties;
      if (!worksheet)
        throw new HttpError(
          400,
          "WORKSHEET_REQUIRED",
          "Choose a worksheet first",
        );
      const offset = query.cursor
        ? z.coerce.number().int().min(2).max(1000000).parse(query.cursor)
        : 2;
      const range = sheetRange(
        worksheet.title,
        query.resource === "columns" ? "1:1" : `A${offset}:ZZ${offset + 19}`,
      );
      const result = await api.request(
        `spreadsheets/${query.spreadsheetId}/values/${encodeURIComponent(range)}`,
      );
      const values = z.array(z.array(z.unknown())).parse(result.values ?? []);
      return query.resource === "columns"
        ? {
            options: (values[0] ?? []).map((label, index) => ({
              value: String(index),
              label: String(label || `Column ${index + 1}`),
              description: `Column ${index + 1}`,
            })),
            nextCursor: null,
          }
        : {
            options: values.map((row, index) => ({
              value: String(offset + index),
              label: `Row ${offset + index}: ${row.map(String).filter(Boolean).slice(0, 3).join(" · ").slice(0, 150)}`,
            })),
            nextCursor: values.length === 20 ? String(offset + 20) : null,
          };
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(
        400,
        error instanceof ProviderActionError
          ? error.code
          : "SHEETS_OPTIONS_FAILED",
        error instanceof ProviderActionError
          ? error.message
          : "Could not load spreadsheet fields. Refresh and try again.",
      );
    }
  }

  let url: URL;
  if (query.resource === "spreadsheets") {
    url = new URL("https://www.googleapis.com/drive/v3/files");
    url.search = new URLSearchParams({
      q: "mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false",
      fields: "nextPageToken,files(id,name)",
      pageSize: "100",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
      orderBy: "name",
      ...(query.cursor ? { pageToken: query.cursor } : {}),
    }).toString();
  } else if (query.resource === "worksheets" && query.spreadsheetId) {
    url = new URL(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(query.spreadsheetId)}`,
    );
    url.searchParams.set("fields", "sheets.properties(title)");
  } else return unsupportedResource();
  const body = await optionRequest(url, token, provider);
  if (query.resource === "spreadsheets") {
    const parsed = z
      .object({
        files: z.array(z.object({ id: z.string(), name: z.string() })),
        nextPageToken: z.string().optional(),
      })
      .parse(body);
    return {
      options: parsed.files.map((item) => ({
        value: item.id,
        label: item.name,
      })),
      nextCursor: parsed.nextPageToken || null,
    };
  }
  const parsed = z
    .object({
      sheets: z.array(
        z.object({ properties: z.object({ title: z.string() }) }),
      ),
    })
    .parse(body);
  return {
    options: parsed.sheets.map((item) => ({
      value: `'${item.properties.title.replace(/'/g, "''")}'!A:Z`,
      label: item.properties.title,
    })),
    nextCursor: null,
  };
}
