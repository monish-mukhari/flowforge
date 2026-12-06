import { z } from "zod";
import type { ActionEvent, ActionValidation } from "../types";
export function eventErrors(
  events: ActionEvent[],
  raw: Record<string, unknown>,
  rendered = false,
  rules: ActionValidation = {},
  defaultEvent = "",
  requiresConnection = true,
) {
  const event = events.find(
    (event) => event.value === (raw.event ?? defaultEvent),
  );
  if (!event) return ["Choose an action event."];
  const errors: string[] = [];
  if (
    requiresConnection &&
    !z.string().uuid().safeParse(raw.connectionId).success
  )
    errors.push("Choose a connected account.");
  for (const item of event.fields) {
    const value = raw[item.key];
    if (
      item.required &&
      !(typeof value === "string" && value.trim()) &&
      !rules.optionalField?.(item.key, event, raw, rendered)
    )
      errors.push(`${item.label} is required.`);
    if (
      typeof value !== "string" ||
      !value.trim() ||
      (!rendered && /\{[^{}]+\}/.test(value))
    )
      continue;
    if (
      item.type === "number" &&
      (!/^\d+$/.test(value) || Number(value) > 1000000)
    )
      errors.push(`${item.label} must be a non-negative integer.`);
    if (item.options && !item.options.some((option) => option.value === value))
      errors.push(`Choose a valid ${item.label.toLowerCase()}.`);
    errors.push(...(rules.field?.(item, value, event) ?? []));
  }
  return [...errors, ...(rules.complete?.(event, raw) ?? [])];
}
export function eventSchema(
  events: ActionEvent[],
  rules: ActionValidation = {},
  defaultEvent = "",
  requiresConnection = true,
) {
  return z.record(z.string(), z.unknown()).superRefine((value, ctx) => {
    for (const message of eventErrors(
      events,
      value,
      false,
      rules,
      defaultEvent,
      requiresConnection,
    ))
      ctx.addIssue({ code: "custom", message });
  });
}
export function identifierErrors(label: string, value: string) {
  return /^[A-Za-z0-9_-]{1,512}$/.test(value)
    ? []
    : [`Enter a valid ${label.toLowerCase()} ID.`];
}
export function arrayErrors(label: string, value: string, nested = false) {
  try {
    const parsed = JSON.parse(value);
    if (
      !Array.isArray(parsed) ||
      parsed.length > 500 ||
      (nested && !parsed.every(Array.isArray))
    )
      throw new Error();
    return [];
  } catch {
    return [`${label} must be a valid JSON array (maximum 500 items).`];
  }
}
