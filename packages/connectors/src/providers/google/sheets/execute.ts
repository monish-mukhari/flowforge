import { createHash } from "node:crypto";
import { z } from "zod";
import { identifier, integer } from "../../../shared/identifiers";
import { ProviderApi, ProviderActionError } from "../../../shared/http-client";
export async function sheetProperties(api: ProviderApi, spreadsheetId: string) {
  const response = await api.request(
    `spreadsheets/${identifier(spreadsheetId)}`,
    "GET",
    undefined,
    { fields: "spreadsheetId,properties.title,sheets.properties" },
  );
  return z
    .object({
      spreadsheetId: z.string(),
      properties: z.object({ title: z.string() }).optional(),
      sheets: z
        .array(
          z.object({
            properties: z.object({
              sheetId: z.number().int(),
              title: z.string(),
              gridProperties: z
                .object({ rowCount: z.number(), columnCount: z.number() })
                .optional(),
            }),
          }),
        )
        .default([]),
    })
    .parse(response);
}
export function sheetRange(title: string, cells: string) {
  if (
    !/^(?:[A-Z]+[1-9]\d*(?::[A-Z]+[1-9]\d*)?|[A-Z]+:[A-Z]+|[1-9]\d*:[1-9]\d*)$/i.test(
      cells,
    )
  )
    throw new ProviderActionError(
      "Enter a cell range inside the selected worksheet, such as A1:D100.",
    );
  return `'${title.replace(/'/g, "''")}'!${cells}`;
}
function rowValues(raw: string, multiple = false) {
  const cell = z.union([
    z.string().max(50000),
    z.number().finite(),
    z.boolean(),
    z.null(),
  ]);
  return multiple
    ? z.array(z.array(cell).max(500)).max(500).parse(JSON.parse(raw))
    : z.array(cell).max(500).parse(JSON.parse(raw));
}
export async function executeSheetsAction(
  api: ProviderApi,
  metadata: Record<string, string>,
  idempotencyKey = "standalone",
) {
  const event = metadata.event || "append_row";
  if (event === "tabs") return sheetProperties(api, metadata.spreadsheetId!);
  if (event === "create_spreadsheet") {
    const headers = metadata.headers
      ? z.array(z.string()).max(500).parse(JSON.parse(metadata.headers))
      : [];
    return api.request("spreadsheets", "POST", {
      properties: { title: metadata.title },
      sheets: [
        {
          properties: { title: "Sheet1" },
          ...(headers.length
            ? {
                data: [
                  {
                    rowData: [
                      {
                        values: headers.map((value) => ({
                          userEnteredValue: { stringValue: value },
                        })),
                      },
                    ],
                  },
                ],
              }
            : {}),
        },
      ],
    });
  }
  const spreadsheetId = identifier(metadata.spreadsheetId!),
    path = `spreadsheets/${spreadsheetId}`;
  if (event === "create_worksheet") {
    const headers = metadata.headers
      ? z.array(z.string()).max(500).parse(JSON.parse(metadata.headers))
      : [];
    const sheetId =
      createHash("sha256").update(idempotencyKey).digest().readUInt32BE(0) %
      2147483647;
    const existing = (await sheetProperties(api, spreadsheetId)).sheets.find(
      (item) => item.properties.sheetId === sheetId,
    );
    if (existing) {
      if (existing.properties.title !== metadata.title)
        throw new ProviderActionError(
          "Worksheet ID collision. Choose a different worksheet title and test again.",
        );
      return { recovered: true, properties: existing.properties };
    }
    return api.request(`${path}:batchUpdate`, "POST", {
      requests: [
        { addSheet: { properties: { sheetId, title: metadata.title } } },
        ...(headers.length
          ? [
              {
                updateCells: {
                  start: { sheetId, rowIndex: 0, columnIndex: 0 },
                  rows: [
                    {
                      values: headers.map((value) => ({
                        userEnteredValue: { stringValue: value },
                      })),
                    },
                  ],
                  fields: "userEnteredValue",
                },
              },
            ]
          : []),
      ],
    });
  }
  // Old snapshots used an A1 range rather than a worksheet ID. Keep that path valid.
  if (!metadata.sheetId && metadata.range && event === "append_row")
    return api.request(
      `${path}/values/${encodeURIComponent(metadata.range)}:append`,
      "POST",
      { majorDimension: "ROWS", values: [rowValues(metadata.values!)] },
      { valueInputOption: "USER_ENTERED", insertDataOption: "INSERT_ROWS" },
    );
  // Worksheet IDs are non-negative int32 identifiers, not bounded row indexes.
  const selectedSheetId = z.coerce
    .number()
    .int()
    .min(0)
    .max(2_147_483_647)
    .parse(metadata.sheetId);
  const properties = (await sheetProperties(api, spreadsheetId)).sheets.find(
    (item) => item.properties.sheetId === selectedSheetId,
  )?.properties;
  if (!properties)
    throw new ProviderActionError(
      "The selected worksheet no longer exists. Refresh the worksheet field.",
    );
  const sheetId = properties.sheetId,
    width = properties.gridProperties?.columnCount ?? 26;
  const batch = (request: unknown) =>
    api.request(`${path}:batchUpdate`, "POST", { requests: [request] });
  if (
    metadata.columnHeaders &&
    ["append_row", "prepend_row", "update_row"].includes(event)
  ) {
    const current = await api.request(
      `${path}/values/${encodeURIComponent(sheetRange(properties.title, "1:1"))}`,
    );
    const headers =
      z.array(z.array(z.unknown())).parse(current.values ?? [])[0] ?? [];
    if (
      JSON.stringify(
        headers.map((value, index) => String(value || `Column ${index + 1}`)),
      ) !== metadata.columnHeaders
    )
      throw new ProviderActionError(
        "Spreadsheet columns changed since configuration. Refresh column fields and review the mapping before running.",
        "SHEET_COLUMNS_CHANGED",
      );
  }
  if (["append_row", "append_rows"].includes(event))
    return api.request(
      `${path}/values/${encodeURIComponent(`'${properties.title.replace(/'/g, "''")}'`)}:append`,
      "POST",
      {
        majorDimension: "ROWS",
        values:
          event === "append_rows"
            ? rowValues(metadata.values!, true)
            : [rowValues(metadata.values!)],
      },
      { valueInputOption: "USER_ENTERED", insertDataOption: "INSERT_ROWS" },
    );
  if (event === "prepend_row") {
    const values = rowValues(metadata.values!) as (
      | string
      | number
      | boolean
      | null
    )[];
    const cells = values.map((value) =>
      value === null
        ? {}
        : {
            userEnteredValue:
              typeof value === "number"
                ? { numberValue: value }
                : typeof value === "boolean"
                  ? { boolValue: value }
                  : { stringValue: value },
          },
    );
    return api.request(`${path}:batchUpdate`, "POST", {
      requests: [
        {
          insertDimension: {
            range: { sheetId, dimension: "ROWS", startIndex: 1, endIndex: 2 },
            inheritFromBefore: false,
          },
        },
        {
          updateCells: {
            start: { sheetId, rowIndex: 1, columnIndex: 0 },
            rows: [{ values: cells }],
            fields: "userEnteredValue",
          },
        },
      ],
    });
  }
  if (event === "rename_sheet")
    return batch({
      updateSheetProperties: {
        properties: { sheetId, title: metadata.title },
        fields: "title",
      },
    });
  if (event === "copy_worksheet")
    return api.request(`${path}/sheets/${sheetId}:copyTo`, "POST", {
      destinationSpreadsheetId: identifier(metadata.destinationSpreadsheetId!),
    });
  if (event === "change_sheet_properties") {
    const properties: Record<string, unknown> = { sheetId };
    const grid: Record<string, number> = {};
    const fields: string[] = [];
    for (const [key, target] of [
      ["frozenRows", "frozenRowCount"],
      ["frozenColumns", "frozenColumnCount"],
    ])
      if (metadata[key!]?.trim()) {
        grid[target!] = integer(metadata[key!]!);
        fields.push(`gridProperties.${target}`);
      }
    if (Object.keys(grid).length) properties.gridProperties = grid;
    if (metadata.position?.trim()) {
      properties.index = integer(metadata.position);
      fields.push("index");
    }
    if (metadata.hidden?.trim()) {
      properties.hidden =
        z.enum(["true", "false"]).parse(metadata.hidden) === "true";
      fields.push("hidden");
    }
    return batch({
      updateSheetProperties: { properties, fields: fields.join(",") },
    });
  }
  if (event === "lookup_row") {
    const column = integer(metadata.column!, 0);
    const result = await api.request(
      `${path}/values/${encodeURIComponent(`'${properties.title.replace(/'/g, "''")}'!A1:ZZ10000`)}`,
    );
    const rows = z.array(z.array(z.unknown())).parse(result.values ?? []);
    if (column >= width)
      throw new ProviderActionError("Lookup column is outside the worksheet.");
    const index = rows.findIndex(
      (values, index) =>
        index > 0 && String(values[column] ?? "") === metadata.lookupValue,
    );
    return index < 0
      ? { found: false }
      : { found: true, row: index + 1, values: rows[index] };
  }
  if (event === "get_range")
    return api.request(
      `${path}/values/${encodeURIComponent(sheetRange(properties.title, metadata.a1Range!))}`,
    );
  const row = integer(metadata.row!, 1),
    range = sheetRange(properties.title, `${row}:${row}`);
  if (event === "get_row")
    return {
      row,
      ...(await api.request(`${path}/values/${encodeURIComponent(range)}`)),
    };
  if (event === "clear_row")
    return api.request(
      `${path}/values/${encodeURIComponent(range)}:clear`,
      "POST",
      {},
    );
  if (event === "delete_row")
    return batch({
      deleteDimension: {
        range: {
          sheetId,
          dimension: "ROWS",
          startIndex: row - 1,
          endIndex: row,
        },
      },
    });
  if (event === "update_row")
    return api.request(
      `${path}/values/${encodeURIComponent(range)}`,
      "PUT",
      { values: [rowValues(metadata.values!)] },
      { valueInputOption: "USER_ENTERED" },
    );
  throw new ProviderActionError(
    "Choose a supported Google Sheets action event.",
  );
}
