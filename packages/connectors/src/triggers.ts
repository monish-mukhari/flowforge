import { z } from "zod";
import { connectorDefinition } from "./catalog";
export {
  WEBHOOK_EVENTS,
  pollHeaders,
  pollingConfigSchema,
} from "./builtins/webhook/trigger-definition";
export type { WebhookEvent } from "./builtins/webhook/trigger-definition";
export function triggerEvent(
  id: string,
  metadata: Record<string, unknown>,
): string {
  return typeof metadata.event === "string"
    ? metadata.event
    : (connectorDefinition(id)?.trigger?.defaultEvent ?? "");
}
export function triggerConfig(
  id: string,
  raw: unknown,
): Record<string, unknown> {
  const definition = connectorDefinition(id)?.trigger;
  if (!definition) throw new Error("Choose a supported trigger event");
  return definition.schema.parse(
    z.record(z.string(), z.unknown()).parse(raw ?? {}),
  );
}
export function triggerConfigErrors(id: string, metadata: unknown): string[] {
  try {
    triggerConfig(id, metadata);
    return [];
  } catch (error) {
    return error instanceof z.ZodError
      ? error.issues.map(
          (issue) =>
            `${issue.path.join(".")}${issue.path.length ? ": " : ""}${issue.message}`,
        )
      : [
          error instanceof Error
            ? error.message
            : "Configure the trigger correctly",
        ];
  }
}
