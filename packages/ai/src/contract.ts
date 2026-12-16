import { z } from "zod";

// Persist the chosen model ID in each published workflow snapshot.
export const AI_MODEL = "gpt-4.1-mini-2025-04-14";
export const GEMINI_MODEL = "gemini-3.1-flash-lite";
export const JONA_TIERS = [
  {
    id: "standard",
    name: "Standard",
    credits: 1,
    description: "Quick summaries and everyday tasks",
  },
  {
    id: "prime",
    name: "Prime",
    credits: 3,
    description: "More capable reasoning and richer content",
  },
  {
    id: "pro",
    name: "Pro",
    credits: 5,
    description: "Complex analysis and demanding prompts",
  },
  {
    id: "byok",
    name: "Bring your own key",
    credits: 1,
    description: "Your model account, connected securely",
  },
] as const;
export const JONA_MODELS = [
  {
    id: GEMINI_MODEL,
    name: "Gemini 3.1 Flash-Lite",
    provider: "gemini",
    tier: "standard",
  },
  { id: AI_MODEL, name: "GPT-4.1 mini", provider: "openai", tier: "standard" },
  {
    id: "gemini-3.8-flash",
    name: "Gemini 3.8 Flash",
    provider: "gemini",
    tier: "prime",
  },
  {
    id: "gpt-4.1-2025-04-14",
    name: "GPT-4.1",
    provider: "openai",
    tier: "prime",
  },
  {
    id: "gemini-3.1-pro-preview",
    name: "Gemini 3.1 Pro (preview)",
    provider: "gemini",
    tier: "pro",
  },
  { id: "gpt-5.4", name: "GPT-5.4", provider: "openai", tier: "pro" },
] as const;
export type JonaTier = (typeof JONA_TIERS)[number]["id"];
export function jonaCredits(tier: JonaTier) {
  return JONA_TIERS.find((item) => item.id === tier)!.credits;
}
export const AI_PROMPT_VERSION = "text-v1";
export const AI_MAX_CALLS_PER_RUN = 5;
export const aiActionSchema = z
  .object({
    memoryKey: z.string().trim().max(128).optional(),
    responseFields: z
      .string()
      .trim()
      .max(300)
      .regex(/^(?:[A-Za-z][A-Za-z0-9_]*(?:,\s*[A-Za-z][A-Za-z0-9_]*)*)?$/)
      .optional(),
    tool: z.enum(["none", "auto", "count", "sum"]).optional(),
    instructions: z.string().trim().min(1).max(4_000),
    input: z.string().trim().min(1).max(12_000),
    provider: z.enum(["openai", "gemini"]).optional(),
    tier: z.enum(["standard", "prime", "pro", "byok"]).optional(),
    connectionId: z.string().uuid().optional(),
    model: z.string().min(1).optional(),
    maxOutputTokens: z.coerce.number().int().min(64).max(1_024).default(512),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.tool === "auto" && value.responseFields)
      context.addIssue({
        code: "custom",
        path: ["tool"],
        message: "Select a fixed tool for structured responses.",
      });
    const selected = JONA_MODELS.find((item) => item.id === value.model);
    if (value.model && value.model !== "auto" && !selected)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["model"],
        message: "Choose a supported Jona model",
      });
    if (selected && value.provider && selected.provider !== value.provider)
      context.addIssue({
        code: "custom",
        path: ["model"],
        message: "Model does not match the selected AI provider",
      });
    if (
      selected &&
      value.tier &&
      value.tier !== "byok" &&
      selected.tier !== value.tier
    )
      context.addIssue({
        code: "custom",
        path: ["tier"],
        message: "Model does not belong to this tier",
      });
    if (value.tier === "byok" && (!value.connectionId || !value.provider))
      context.addIssue({
        code: "custom",
        path: ["connectionId"],
        message: "Choose your AI key connection",
      });
    if (value.tier !== "byok" && value.connectionId)
      context.addIssue({
        code: "custom",
        path: ["connectionId"],
        message: "Key connections are only used in BYOK mode",
      });
  })
  .transform((value) => {
    const selected = JONA_MODELS.find((item) => item.id === value.model);
    const tier = value.tier ?? selected?.tier ?? "standard";
    const provider = selected?.provider ?? value.provider ?? "gemini";
    const model =
      selected?.id ??
      JONA_MODELS.find(
        (item) =>
          item.provider === provider &&
          item.tier === (tier === "byok" ? "standard" : tier),
      )!.id;
    return { ...value, tier, provider, model };
  });
