import {
  tokenDefinition,
  personalToken,
  action,
} from "../../shared/token-definition";
import { field } from "../../shared/fields";
import type { ActionEvent } from "../../types";

const model = field("model", "Model ID");
const prompt = field("prompt", "Prompt", { type: "textarea" });
const vector = field("vector", "Embedding (JSON array)", {
  type: "textarea",
  acceptsJson: true,
});
const collection = field("collection", "Collection");
const index = field("index", "Index");
const chat = [
  action("models", "List models", "List available model IDs.", [], true),
  action(
    "generate",
    "Generate text",
    "Sends this prompt to the selected model and may incur usage charges.",
    [model, prompt],
  ),
];
function define<K extends string>(
  key: K,
  name: string,
  description: string,
  actions: ActionEvent[] = chat,
) {
  const def = tokenDefinition({
    key,
    name,
    description,
    actions,
    ...(key === "openrouter" ? { oauthProvider: "openrouter" as const } : {}),
    credential: {
      label: name + " API key",
      help: "Use a scoped provider key. It is encrypted in Connections and excluded from workflow definitions.",
      valid: personalToken,
    },
    validateField(item, value) {
      if (
        ["index", "collection", "voiceId"].includes(item.key) &&
        !/^[a-zA-Z0-9_-]{1,128}$/.test(value)
      )
        return ["Enter a valid resource name."];
      if (item.key === "vector") {
        try {
          const values = JSON.parse(value);
          if (
            !Array.isArray(values) ||
            !values.length ||
            values.length > 4096 ||
            !values.every(Number.isFinite)
          )
            throw new Error();
        } catch {
          return ["Enter an array of up to 4,096 finite numbers."];
        }
      }
      if (item.key === "url") {
        try {
          const url = new URL(value);
          if (url.protocol !== "https:" || url.username || url.password)
            throw new Error();
        } catch {
          return ["Enter an HTTPS media URL."];
        }
      }
      return [];
    },
  });
  return {
    ...def,
    icon: {
      ...def.icon,
      monochrome: [
        "anthropic",
        "groq",
        "ollama",
        "openrouter",
        "elevenlabs",
        "pinecone",
        "deepgram",
      ].includes(key),
    },
  };
}
export const aiDefinitions = {
  anthropic: define(
    "anthropic",
    "Anthropic",
    "Generate text with a Claude model.",
  ),
  groq: define("groq", "Groq", "Generate text using GroqCloud."),
  mistral: define(
    "mistral",
    "Mistral AI",
    "Generate text using a Mistral model.",
  ),
  ollama: define("ollama", "Ollama Cloud", "Use hosted Ollama models."),
  openrouter: define(
    "openrouter",
    "OpenRouter",
    "Choose a model and generate text using OpenRouter.",
  ),
  elevenlabs: define(
    "elevenlabs",
    "ElevenLabs",
    "Inspect voices and speech generation history.",
    [
      action("voices", "List voices", "List available voices.", [], true),
      action(
        "voice",
        "Get voice",
        "Read one voice.",
        [field("voiceId", "Voice ID")],
        true,
      ),
      action(
        "history",
        "List speech history",
        "List recent generations.",
        [],
        true,
      ),
    ],
  ),
  deepgram: define(
    "deepgram",
    "Deepgram",
    "Transcribe a recording from an HTTPS URL.",
    [
      action(
        "transcribe",
        "Transcribe audio",
        "Sends a media URL to Deepgram and may incur usage charges.",
        [field("url", "Recording URL")],
      ),
    ],
  ),
  pinecone: define(
    "pinecone",
    "Pinecone",
    "Browse indexes and retrieve similar vectors.",
    [
      action("indexes", "List indexes", "Read available indexes.", [], true),
      action(
        "query",
        "Query vectors",
        "Read the five closest matches.",
        [index, vector],
        true,
      ),
    ],
  ),
  qdrant: define(
    "qdrant",
    "Qdrant Cloud",
    "Search the configured cloud cluster.",
    [
      action(
        "collections",
        "List collections",
        "Read available collections.",
        [],
        true,
      ),
      action(
        "query",
        "Query points",
        "Read the five closest points.",
        [collection, vector],
        true,
      ),
    ],
  ),
};
