import { actionEvent, missingScopes } from "@repo/connectors/catalog";
import { aiActionSchema } from "@repo/ai/contract";
import prisma from "@repo/db/client";
import { HttpError } from "../../errors";
import {
  validateConnectorConfiguration,
  type WorkflowActionInput,
} from "../../workflow-definition";

export async function ensureAvailableConnectors(
  userId: number,
  triggerId: string,
  actions: WorkflowActionInput[],
) {
  const [trigger, availableActions] = await Promise.all([
    prisma.availableTrigger.findUnique({
      where: { id: triggerId },
      select: { id: true },
    }),
    prisma.availableAction.findMany({
      where: { id: { in: actions.map((action) => action.availableActionId) } },
      select: { id: true },
    }),
  ]);
  const requestedActionIds = new Set(
    actions.map((action) => action.availableActionId),
  );
  if (!trigger || availableActions.length !== requestedActionIds.size)
    throw new HttpError(
      400,
      "UNKNOWN_CONNECTOR",
      "Workflow contains an unavailable trigger or action",
    );
  validateConnectorConfiguration(actions);
  for (const action of actions) {
    if (action.availableActionId !== "ai") continue;
    const configuration = aiActionSchema.parse(action.actionMetadata ?? {});
    if (
      configuration.tier !== "byok" &&
      !(process.env.JONA_MANAGED_TIERS ?? "standard,prime,pro")
        .split(",")
        .includes(configuration.tier)
    )
      throw new HttpError(
        400,
        "JONA_TIER_UNAVAILABLE",
        "Managed capacity for this Jona tier is not enabled. Choose another tier or use your own key.",
      );
    if (
      configuration.tier !== "byok" &&
      !(process.env.JONA_MANAGED_PROVIDERS ?? "gemini")
        .split(",")
        .includes(configuration.provider)
    )
      throw new HttpError(
        400,
        "JONA_MODEL_UNAVAILABLE",
        "This managed Jona model is not currently enabled",
      );
  }
  const requestedConnections = actions.flatMap((action) => {
    const connectionId = action.actionMetadata?.connectionId;
    return typeof connectionId === "string"
      ? [{ id: connectionId, connectorKey: action.availableActionId }]
      : [];
  });
  if (requestedConnections.length) {
    const connections = await prisma.appConnection.findMany({
      where: {
        id: { in: requestedConnections.map((connection) => connection.id) },
        status: { not: "REVOKED" },
        OR: [{ userId }, { organization: { members: { some: { userId } } } }],
      },
      select: {
        id: true,
        connectorKey: true,
        externalAccountName: true,
        scopes: true,
      },
    });
    const byId = new Map(
      connections.map((connection) => [connection.id, connection]),
    );
    for (const action of actions) {
      const event = actionEvent(
        action.availableActionId,
        action.actionMetadata ?? {},
      );
      const id = action.actionMetadata?.connectionId;
      const connection = typeof id === "string" ? byId.get(id) : undefined;
      if (
        event &&
        connection &&
        missingScopes(connection.scopes, event.scopes).length
      )
        throw new HttpError(
          400,
          "CONNECTION_PERMISSIONS_REQUIRED",
          `Reconnect ${action.availableActionId} in Setup to grant permission for ${event.label}`,
        );
    }
    const invalid = requestedConnections.some(
      (connection) =>
        byId.get(connection.id)?.connectorKey !== connection.connectorKey,
    );
    for (const action of actions.filter(
      (item) => item.availableActionId === "ai",
    )) {
      const configuration = aiActionSchema.parse(action.actionMetadata ?? {});
      if (
        configuration.tier === "byok" &&
        (!configuration.connectionId ||
          byId.get(configuration.connectionId)?.externalAccountName !==
            configuration.provider)
      )
        throw new HttpError(
          400,
          "JONA_CONNECTION_MISMATCH",
          "Choose a key connection for the selected model provider",
        );
    }
    if (
      invalid ||
      connections.length !==
        new Set(requestedConnections.map((item) => item.id)).size
    )
      throw new HttpError(
        400,
        "INVALID_CONNECTION",
        "Workflow uses a missing, revoked, or incompatible connection",
      );
  }
}
