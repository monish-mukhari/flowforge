import { prepareTask } from "./context";
import { AIActionError, generateText } from "@repo/ai/client";
import { aiActionSchema, jonaCredits } from "@repo/ai/contract";
import type { CredentialContext, HostActionRuntime } from "../../host-types";
export async function execute(context: CredentialContext) {
  const { actionMetadata } = context;

  const configuration = aiActionSchema.parse(actionMetadata);
  let apiKey: string | undefined;
  if (configuration.tier === "byok") {
    const credentials = await context.connectionCredentials(
      configuration.connectionId!,
      "ai",
    );
    if (
      credentials.provider !== configuration.provider ||
      typeof credentials.apiKey !== "string"
    )
      throw new AIActionError(
        "JONA_CONNECTION_MISMATCH: Choose a key for the selected model provider",
      );
    apiKey = credentials.apiKey;
  } else if (
    !(process.env.JONA_MANAGED_TIERS ?? "standard,prime,pro")
      .split(",")
      .includes(configuration.tier)
  ) {
    throw new AIActionError(
      "JONA_TIER_UNAVAILABLE: Managed capacity for this tier is not enabled",
    );
  } else if (
    !(process.env.JONA_MANAGED_PROVIDERS ?? "gemini")
      .split(",")
      .includes(configuration.provider)
  ) {
    throw new AIActionError(
      "JONA_MODEL_UNAVAILABLE: This managed model is not enabled",
    );
  }
  const task = await prepareTask(context, configuration);
  const result = await generateText({
    apiKey,
    configuration: {
      ...configuration,
      input: task.input,
      instructions: task.instructions,
    },
    signal: context.signal,
  });
  return {
    ...result,
    ...(await task.complete(result.text)),
    billing: {
      tier: configuration.tier,
      credits: jonaCredits(configuration.tier),
      mode: configuration.tier === "byok" ? "byok" : "managed",
    },
  };
}
export const runtime: HostActionRuntime = {
  key: "ai",
  versions: { 1: execute },
};
