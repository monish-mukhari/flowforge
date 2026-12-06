import type { ConnectorDefinition } from "../../../types";
import { SHEETS_ACTIONS } from "./actions";
import { sheetsValidation } from "./validation";
import { eventSchema } from "../../../shared/validation";
import { SHEETS_TRIGGERS, sheetsTriggerSchema } from "./trigger-definition";
export const sheetsDefinition: ConnectorDefinition = {
  key: "google-sheets",
  icon: { src: "/connectors/googlesheets.png" },
  accountFields: [
    "spreadsheetId",
    "sheetId",
    "range",
    "row",
    "column",
    "values",
    "columnHeaders",
  ],
  dependencies: {
    spreadsheetId: [
      "sheetId",
      "range",
      "row",
      "column",
      "values",
      "columnHeaders",
    ],
    sheetId: ["row", "column", "values", "columnHeaders"],
  },
  provider: "google",
  version: 1,
  name: "Google Sheets",
  description: "Append a row to a spreadsheet using Google OAuth.",
  image: "google-sheets",
  authType: "OAUTH2",
  oauthProvider: "google-sheets",
  fields: [
    {
      key: "connectionId",
      label: "Google connection",
      type: "connection",
      required: true,
    },
    {
      key: "spreadsheetId",
      label: "Spreadsheet ID",
      type: "text",
      required: true,
      placeholder: "1AbC...",
    },
    {
      key: "range",
      label: "Range",
      type: "text",
      required: true,
      placeholder: "Sheet1!A:Z",
    },
    {
      key: "values",
      label: "Row values (JSON array)",
      type: "textarea",
      required: true,
      placeholder: '["{customer.name}","{customer.email}"]',
    },
  ],
  actions: SHEETS_ACTIONS,
  validation: sheetsValidation,
  defaultActionEvent: "append_row",
  schema: eventSchema(SHEETS_ACTIONS, sheetsValidation, "append_row"),
  trigger: { events: SHEETS_TRIGGERS, schema: sheetsTriggerSchema },
};
