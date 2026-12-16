import type { ActionEvent, EventField } from "../../../types";
import { field } from "../../../shared/fields";
const spreadsheet = field("spreadsheetId", "Spreadsheet", {
  resource: "spreadsheets",
});
const worksheet = field("sheetId", "Worksheet", { resource: "sheet-tabs" });
const row = field("row", "Row", {
  resource: "rows",
  help: "Row numbers start at 1; row 1 is usually the header.",
});
const values = field("values", "Row values", {
  type: "row",
  widget: "sheets-row",
  help: "Map values to columns, or use a JSON array in advanced mode.",
});
const table = [spreadsheet, worksheet];
const sheetsScopes = ["https://www.googleapis.com/auth/spreadsheets"];
function sheets(
  value: string,
  label: string,
  description: string,
  fields: EventField[],
  readOnly = false,
): ActionEvent {
  return {
    value,
    label,
    description,
    fields,
    readOnly,
    scopes: sheetsScopes,
    effect: readOnly
      ? `Reads your spreadsheet: ${label}.`
      : `Changes your real spreadsheet: ${label}.`,
  };
}
export const SHEETS_ACTIONS: ActionEvent[] = [
  sheets(
    "append_row",
    "Create Spreadsheet Row",
    "Add a row at the bottom of the selected worksheet.",
    [...table, values],
  ),
  sheets(
    "append_rows",
    "Create Multiple Spreadsheet Rows",
    "Append multiple rows from a JSON array of arrays.",
    [
      ...table,
      field("values", "Rows (JSON array of arrays)", { type: "textarea" }),
    ],
  ),
  sheets(
    "prepend_row",
    "Create Spreadsheet Row at Top",
    "Insert a row immediately after the header.",
    [...table, values],
  ),
  sheets(
    "update_row",
    "Update Spreadsheet Row",
    "Replace the selected row's supplied cells.",
    [...table, row, values],
  ),
  sheets(
    "clear_row",
    "Clear Spreadsheet Row",
    "Clear cell contents while keeping the row in place.",
    [...table, row],
  ),
  sheets(
    "delete_row",
    "Delete Spreadsheet Row",
    "Remove a row; following rows move up.",
    [...table, row],
  ),
  sheets(
    "lookup_row",
    "Lookup Spreadsheet Row",
    "Find the first row with an exact column match.",
    [
      ...table,
      field("column", "Lookup column", { resource: "columns" }),
      field("lookupValue", "Lookup value"),
    ],
    true,
  ),
  sheets(
    "get_row",
    "Get Row by ID",
    "Read a row by its number.",
    [...table, row],
    true,
  ),
  sheets(
    "get_range",
    "Get Data Range",
    "Read a specific A1 cell range within the worksheet.",
    [...table, field("a1Range", "Cell range", { placeholder: "A1:D100" })],
    true,
  ),
  sheets(
    "create_spreadsheet",
    "Create Spreadsheet",
    "Create a spreadsheet with optional column headers.",
    [
      field("title", "Spreadsheet title"),
      field("headers", "Headers (JSON array)", {
        type: "textarea",
        required: false,
      }),
    ],
  ),
  sheets(
    "create_worksheet",
    "Create Worksheet",
    "Create a worksheet with optional column headers.",
    [
      spreadsheet,
      field("title", "Worksheet title"),
      field("headers", "Headers (JSON array)", {
        type: "textarea",
        required: false,
      }),
    ],
  ),
  sheets("rename_sheet", "Rename Sheet", "Rename the selected worksheet.", [
    ...table,
    field("title", "New worksheet name"),
  ]),
  sheets(
    "copy_worksheet",
    "Copy Worksheet",
    "Copy a worksheet into the selected destination spreadsheet.",
    [...table, field("destinationSpreadsheetId", "Destination spreadsheet ID")],
  ),
  sheets(
    "change_sheet_properties",
    "Change Sheet Properties",
    "Set frozen rows/columns, position, or visibility.",
    [
      ...table,
      field("frozenRows", "Frozen rows", { type: "number", required: false }),
      field("frozenColumns", "Frozen columns", {
        type: "number",
        required: false,
      }),
      field("position", "Sheet position (starts at 0)", {
        type: "number",
        required: false,
      }),
      field("hidden", "Hidden", {
        required: false,
        type: "select",
        options: [
          { value: "false", label: "Visible" },
          { value: "true", label: "Hidden" },
        ],
      }),
    ],
  ),
  sheets(
    "tabs",
    "List worksheets",
    "Read worksheet identifiers and properties.",
    [spreadsheet],
    true,
  ),
];
