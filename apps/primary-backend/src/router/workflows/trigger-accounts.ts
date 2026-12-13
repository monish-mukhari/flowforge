import {
  accessibleOAuthConnection,
  accessibleOAuthToken,
} from "@repo/db/oauth-connection";
import { GmailClient } from "@repo/connectors/providers/google/gmail/client";
import { gmailConnection, gmailAccessToken } from "@repo/db/gmail-connection";
import { HttpError } from "../../errors";
import { pollingAuthentication } from "@repo/db/polling-auth";

export async function checkedPollingAuthentication(
  userId: number,
  connectionId: unknown,
) {
  try {
    return await pollingAuthentication(userId, connectionId);
  } catch {
    throw new HttpError(
      400,
      "POLL_AUTH_UNAVAILABLE",
      "Choose an available saved HTTP connection",
    );
  }
}

export async function checkedGmail(userId: number, connectionId: unknown) {
  try {
    return await gmailConnection(userId, connectionId);
  } catch {
    throw new HttpError(
      400,
      "GMAIL_CONNECTION_UNAVAILABLE",
      "Choose an available Gmail account in Setup",
    );
  }
}
export async function gmailClient(userId: number, connectionId: unknown) {
  await checkedGmail(userId, connectionId);
  try {
    return new GmailClient(
      await gmailAccessToken(userId, connectionId),
      fetch,
      AbortSignal.timeout(120000),
    );
  } catch {
    throw new HttpError(
      400,
      "GMAIL_RECONNECT_REQUIRED",
      "Reconnect your Gmail account in Setup",
    );
  }
}
export async function checkedSheets(userId: number, connectionId: unknown) {
  try {
    return await accessibleOAuthConnection(
      userId,
      "google-sheets",
      connectionId,
    );
  } catch {
    throw new HttpError(
      400,
      "SHEETS_CONNECTION_UNAVAILABLE",
      "Choose an available Google Sheets account in Setup",
    );
  }
}
export async function sheetsToken(userId: number, connectionId: unknown) {
  await checkedSheets(userId, connectionId);
  try {
    return await accessibleOAuthToken(userId, "google-sheets", connectionId);
  } catch {
    throw new HttpError(
      400,
      "SHEETS_RECONNECT_REQUIRED",
      "Reconnect your Google Sheets account in Setup",
    );
  }
}
