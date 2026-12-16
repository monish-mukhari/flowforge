import { builderMetadata, type StarterTemplate } from "./templates";

export type Version = {
  id: string;
  version: number;
  publishedAt: string;
  definition: {
    name: string;
    description?: string;
    trigger: {
      availableTriggerId: string;
      triggerMetadata: Record<string, unknown>;
    };
    actions: {
      availableActionId: string;
      connectorVersion: number;
      actionMetadata: Record<string, unknown>;
      sortingOrder: number;
    }[];
  };
};
export function restoreTemplate(version: Version): StarterTemplate {
  const { name, trigger, actions, description } = version.definition;
  return {
    id: version.id,
    name: name.slice(0, 70) + " v" + version.version,
    description: description ?? "",
    accent: "",
    trigger: trigger.availableTriggerId,
    triggerMetadata: builderMetadata(trigger.triggerMetadata ?? {}),
    actions: [...actions]
      .sort((a, b) => a.sortingOrder - b.sortingOrder)
      .map((a) => ({
        id: a.availableActionId,
        metadata: builderMetadata(a.actionMetadata ?? {}),
      })),
  };
}
export function changedSteps(current: Version, previous: Version) {
  const changes: string[] = [];
  const before = previous.definition,
    after = current.definition;
  if (before.name !== after.name || before.description !== after.description)
    changes.push("Workflow details changed");
  if (JSON.stringify(before.trigger) !== JSON.stringify(after.trigger))
    changes.push("Trigger changed");
  for (
    let i = 0;
    i < Math.max(before.actions.length, after.actions.length);
    i++
  ) {
    const a = before.actions[i],
      b = after.actions[i];
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    changes.push(
      "Action " +
        (i + 1) +
        " " +
        (!a
          ? "added"
          : !b
            ? "removed"
            : a.availableActionId === b.availableActionId
              ? "configuration changed"
              : "replaced") +
        " (" +
        (b ?? a)!.availableActionId +
        ")",
    );
  }
  return changes;
}
