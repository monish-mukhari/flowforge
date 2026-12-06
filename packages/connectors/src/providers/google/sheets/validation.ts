import type { ActionValidation } from "../../../types";
import { identifierErrors, arrayErrors } from "../../../shared/validation";
export const sheetsValidation: ActionValidation = {
  optionalField: (key, event, raw) =>
    key === "sheetId" && event.value === "append_row" && Boolean(raw.range),
  field: (field, value, event) => {
    if (["spreadsheetId", "destinationSpreadsheetId"].includes(field.key))
      return identifierErrors(field.label, value);
    if (
      field.key === "row" &&
      (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 1000000)
    )
      return ["Row must be a positive row number."];
    if (["values", "headers"].includes(field.key))
      return arrayErrors(
        field.label,
        value,
        field.key === "values" && event.value === "append_rows",
      );
    return [];
  },
  complete: (event, raw) =>
    event.value === "change_sheet_properties" &&
    !["frozenRows", "frozenColumns", "position", "hidden"].some((key) =>
      String(raw[key] ?? "").trim(),
    )
      ? ["Set at least one sheet property."]
      : [],
};
