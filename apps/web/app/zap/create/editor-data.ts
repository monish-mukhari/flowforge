import { api } from "../../../lib/api";
import type { AppConnection, AppOption, Zap } from "../../../lib/types";
import { starterTemplates, builderMetadata } from "../../../lib/templates";

export async function loadEditor(
  editId: string | null,
  templateId: string | null,
) {
  const [
    triggerResponse,
    actionResponse,
    walletResponse,
    connectionResponse,
    workflowResponse,
  ] = await Promise.all([
    api.get("/api/v1/trigger/available"),
    api.get("/api/v1/action/available"),
    api.get("/api/v1/user/solana-wallet"),
    api.get("/api/v1/connections"),
    editId ? api.get(`/api/v1/zap/${editId}`) : Promise.resolve(null),
  ]);
  const triggers: AppOption[] = triggerResponse.data.availableTriggers;
  const availableActions: AppOption[] = actionResponse.data.availableActions;
  const workflow = workflowResponse?.data.zap as Zap | undefined;
  const template = starterTemplates.find((item) => item.id === templateId);
  const templateTrigger =
    template && triggers.find((item) => item.id === template.trigger);
  const initial = workflow
    ? {
        name: workflow.name,
        trigger: workflow.trigger?.type,
        triggerMetadata: Object.fromEntries(
          Object.entries(workflow.trigger?.metadata ?? {}).map(
            ([key, value]) => [
              key,
              value && typeof value === "object"
                ? JSON.stringify(value)
                : String(value),
            ],
          ),
        ),
        actions: [...workflow.actions]
          .sort((a, b) => a.sortingOrder - b.sortingOrder)
          .map((action, index) => ({
            key: index + 1,
            app: action.type,
            metadata: builderMetadata(action.metadata ?? {}),
          })),
        dirty: false,
      }
    : template && templateTrigger
      ? {
          name: template.name,
          trigger: templateTrigger,
          triggerMetadata: template.triggerMetadata ?? {},
          actions: template.actions.map((action, index) => ({
            key: Date.now() + index,
            app: availableActions.find((item) => item.id === action.id),
            metadata: { ...action.metadata },
          })),
          dirty: true,
        }
      : undefined;
  return {
    triggers,
    availableActions,
    connections: connectionResponse.data.connections as AppConnection[],
    wallet: walletResponse.data.wallet as {
      publicKey: string;
      network: string;
    } | null,
    initial,
  };
}
