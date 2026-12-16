import type { Prisma } from "@prisma/client";
import { HttpError } from "./errors";

const sensitive =
  /(?:authorization|cookies?|credentials?|password|passwd|secret|token|apikey|privatekey|accesskey|authvalue)$/i;
function omitKey(key: string) {
  const normalized = key.replace(/[^a-z0-9]/gi, "");
  return (
    sensitive.test(normalized) ||
    /^(?:connectionids?|sampledata|testoutput|testresults?)$/i.test(normalized)
  );
}

export function templateMetadata(value: Prisma.JsonValue): Prisma.JsonValue {
  if (Array.isArray(value)) return value.map(templateMetadata);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !omitKey(key))
        .map(([key, entry]) => [key, templateMetadata(entry ?? null)]),
    );
  if (typeof value !== "string") return value;
  // Headers and nested action settings can be stored as JSON strings.
  if (/^\s*[\[{]/.test(value)) {
    try {
      const parsed = JSON.parse(value) as Prisma.JsonValue;
      const cleaned = templateMetadata(parsed);
      return JSON.stringify(cleaned) === JSON.stringify(parsed)
        ? value
        : JSON.stringify(cleaned);
    } catch {
      return value;
    }
  }
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      let changed = Boolean(url.username || url.password);
      url.username = "";
      url.password = "";
      for (const key of [...url.searchParams.keys()])
        if (omitKey(key)) {
          url.searchParams.delete(key);
          changed = true;
        }
      return changed
        ? url.toString().replace(/%7B/gi, "{").replace(/%7D/gi, "}")
        : value;
    } catch {
      return value;
    }
  }
  return value;
}

export function templateDefinition(source: {
  trigger: { triggerId: string; metadata: Prisma.JsonValue } | null;
  actions: {
    actionId: string;
    editor?: Prisma.JsonValue;
    metadata: Prisma.JsonValue;
    sortingOrder: number;
  }[];
}) {
  if (!source.trigger || !source.actions.length || source.actions.length > 25)
    throw new HttpError(
      400,
      "TEMPLATE_STEPS_REQUIRED",
      "Add a trigger and between 1 and 25 actions before creating a template",
    );
  return {
    trigger: source.trigger.triggerId,
    triggerMetadata: templateMetadata(source.trigger.metadata),
    actions: [...source.actions]
      .sort((a, b) => a.sortingOrder - b.sortingOrder)
      .map((action) => ({
        id: action.actionId,
        ...((action.editor as { disabled?: boolean } | null)?.disabled === true
          ? { disabled: true }
          : {}),
        metadata: templateMetadata(action.metadata),
      })),
  } satisfies Prisma.InputJsonObject;
}
