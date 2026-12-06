/** Compatibility exports for existing hosts. Browser code must import /catalog. */
export { ProviderApi,ProviderActionError } from "@repo/connectors/shared/http-client";
export { executeGmailAction } from "@repo/connectors/providers/google/gmail/execute";
export { executeSheetsAction,sheetProperties,sheetRange } from "@repo/connectors/providers/google/sheets/execute";
export { executeSlackAction } from "@repo/connectors/providers/slack/execute";
