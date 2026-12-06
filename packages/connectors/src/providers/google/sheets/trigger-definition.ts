import { z } from "zod";
export const SHEETS_TRIGGERS = [
  {
    value: "new_row",
    label: "New Spreadsheet Row",
    kind: "Polling",
    description: "Watch rows appended at the bottom of a worksheet.",
  },
  {
    value: "new_or_updated_row",
    label: "New or Updated Spreadsheet Row",
    kind: "Polling",
    description: "Watch appended rows and changes to existing rows.",
  },
  {
    value: "updated_row",
    label: "Updated Spreadsheet Row",
    kind: "Polling",
    description:
      "Watch changes to existing rows; new rows establish their baseline without triggering.",
  },
  {
    value: "new_spreadsheet",
    label: "New Spreadsheet",
    kind: "Polling",
    description:
      "Watch newly visible spreadsheets in your connected Google Drive.",
  },
  {
    value: "new_worksheet",
    label: "New Worksheet",
    kind: "Polling",
    description: "Watch new worksheets inside the selected spreadsheet.",
  },
] as const;
export const sheetsTriggerSchema = z
  .object({
    event: z.enum([
      "new_row",
      "new_or_updated_row",
      "updated_row",
      "new_spreadsheet",
      "new_worksheet",
    ]),
    connectionId: z.string().uuid(),
    spreadsheetId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,200}$/)
      .optional()
      .or(z.literal("")),
    sheetId: z
      .string()
      .regex(/^\d{1,10}$/)
      .optional()
      .or(z.literal("")),
    watchColumn: z
      .string()
      .regex(/^\d{1,3}$/)
      .optional()
      .or(z.literal("")),
    intervalSeconds: z.coerce.number().int().min(60).max(86400).default(60),
  })
  .superRefine((value, ctx) => {
    if (value.event !== "new_spreadsheet" && !value.spreadsheetId)
      ctx.addIssue({
        code: "custom",
        path: ["spreadsheetId"],
        message: "Choose a spreadsheet",
      });
    if (
      ["new_row", "new_or_updated_row", "updated_row"].includes(value.event) &&
      !value.sheetId
    )
      ctx.addIssue({
        code: "custom",
        path: ["sheetId"],
        message: "Choose a worksheet",
      });
  });
