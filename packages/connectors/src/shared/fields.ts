import type { EventField } from "../types";
export const field = (
  key: string,
  label: string,
  extra: Partial<EventField> = {},
): EventField => ({ key, label, required: true, ...extra });
