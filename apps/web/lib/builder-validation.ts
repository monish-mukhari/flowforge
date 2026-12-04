import type { AppOption } from "./types";

export function validateAction(action: {
  app?: AppOption;
  metadata: Record<string, string>;
}) {
  if (!action.app) return ["Choose an app for every action."];
  if (action.app.id === "ai") {
    const errors: string[] = [];
    if (action.metadata.tier === "byok" && !action.metadata.connectionId)
      errors.push("Choose a saved key connection for Jona BYOK.");
    if (!action.metadata.instructions?.trim())
      errors.push("Jona requires instructions.");
    if (!action.metadata.input?.trim())
      errors.push("Jona requires input data.");
    if ((action.metadata.instructions?.length ?? 0) > 4000)
      errors.push("Jona instructions must be at most 4,000 characters.");
    if ((action.metadata.input?.length ?? 0) > 12000)
      errors.push("Jona input must be at most 12,000 characters.");
    return errors;
  }
  if (action.app.id === "email") {
    const errors: string[] = [];
    const recipient = action.metadata.email?.trim() ?? "";
    if (!recipient) errors.push("Email actions require a recipient.");
    else if (
      !recipient.includes("{") &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)
    )
      errors.push("Enter a valid email recipient or payload template.");
    if (!action.metadata.body?.trim())
      errors.push("Email actions require a message.");
    return errors;
  }
  if (action.app.id === "solana") {
    const errors: string[] = [];
    const address = action.metadata.address?.trim() ?? "";
    const amount = action.metadata.amount?.trim() ?? "";
    if (!address) errors.push("Solana actions require a wallet address.");
    if (!amount) errors.push("Solana actions require an amount.");
    else if (!amount.includes("{") && !(Number(amount) > 0))
      errors.push("Solana amount must be positive or use a payload template.");
    return errors;
  }
  if (action.app.id === "http") {
    const errors: string[] = [];
    if (!action.metadata.url?.trim())
      errors.push("HTTP actions require a URL.");
    else if (
      !action.metadata.url.includes("{") &&
      !action.metadata.url.startsWith("https://")
    )
      errors.push("HTTP actions require an HTTPS URL.");
    if (!action.metadata.method) errors.push("HTTP actions require a method.");
    for (const field of ["headers", "body"] as const) {
      const value = action.metadata[field]?.trim();
      if (field === "headers" && value) {
        try {
          const headers = JSON.parse(value);
          if (
            !headers ||
            typeof headers !== "object" ||
            Array.isArray(headers) ||
            Object.values(headers).some((entry) => typeof entry !== "string")
          )
            throw new Error();
        } catch {
          errors.push("HTTP headers must be valid JSON.");
        }
      }
    }
    return errors;
  }
  if (action.app.id === "slack") {
    const errors: string[] = [];
    if (!action.metadata.connectionId)
      errors.push("Slack actions require a connection.");
    if (!action.metadata.channel?.trim())
      errors.push("Slack actions require a channel ID.");
    if (!action.metadata.text?.trim())
      errors.push("Slack actions require a message.");
    return errors;
  }
  if (action.app.id === "google-sheets") {
    const errors: string[] = [];
    if (!action.metadata.connectionId)
      errors.push("Google Sheets actions require a connection.");
    if (!action.metadata.spreadsheetId?.trim())
      errors.push("Google Sheets actions require a spreadsheet ID.");
    if (!action.metadata.range?.trim())
      errors.push("Google Sheets actions require a range.");
    if (!action.metadata.values?.trim())
      errors.push("Google Sheets actions require row values.");
    else {
      try {
        if (
          !Array.isArray(
            JSON.parse(
              action.metadata.values.replace(/\{[a-zA-Z0-9_.-]+\}/g, "0"),
            ),
          )
        )
          throw new Error();
      } catch {
        errors.push("Google Sheets row values must be a JSON array.");
      }
    }
    return errors;
  }
  return [];
}
