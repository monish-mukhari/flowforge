import { tokenRuntime } from "../../shared/token-runtime";
import { boundedJson } from "../../builtins/data-values";
import { aiDefinitions } from "./definition";
type Key = keyof typeof aiDefinitions;
const base: Record<Key, string> = {
  anthropic: "https://api.anthropic.com/v1/",
  groq: "https://api.groq.com/openai/v1/",
  mistral: "https://api.mistral.ai/v1/",
  ollama: "https://ollama.com/api/",
  openrouter: "https://openrouter.ai/api/v1/",
  elevenlabs: "https://api.elevenlabs.io/v1/",
  deepgram: "https://api.deepgram.com/v1/",
  pinecone: "https://api.pinecone.io/",
  qdrant: "",
};
function adapter<K extends Key>(key: K) {
  return tokenRuntime<K>(
    { ...aiDefinitions[key], key },
    async ({ token, op, request, fields: f }) => {
      let root = base[key];
      const headers: Record<string, string> = {};
      if (key === "anthropic") {
        headers["x-api-key"] = token;
        headers["anthropic-version"] = "2023-06-01";
      } else if (key === "elevenlabs") headers["xi-api-key"] = token;
      else if (key === "pinecone") {
        headers["Api-Key"] = token;
        headers["X-Pinecone-API-Version"] = "2025-10";
      } else if (key === "qdrant") {
        const url = new URL(process.env.QDRANT_CLOUD_URL ?? "");
        if (
          url.protocol !== "https:" ||
          !url.hostname.endsWith(".cloud.qdrant.io") ||
          url.username ||
          url.password ||
          !["", "6333"].includes(url.port)
        )
          throw new Error("Invalid cluster.");
        root = url.origin + "/";
        headers["api-key"] = token;
      } else
        headers.authorization =
          (key === "deepgram" ? "Token " : "Bearer ") + token;
      const send = (path: string, body?: unknown) =>
        request({ url: root + path, headers, body });
      const models = key === "ollama" ? "tags" : "models";
      if (op === "test") {
        await send(
          (
            {
              elevenlabs: "voices",
              deepgram: "projects",
              pinecone: "indexes",
              qdrant: "collections",
              openrouter: "key",
            } as Partial<Record<Key, string>>
          )[key] ?? models,
        );
        return { connected: true };
      }
      if (op === "models") {
        const data = await send(models);
        const items = (data.data ?? data.models)
          .slice(0, 200)
          .map((m: { id?: string; name?: string }) => m.id ?? m.name);
        return { items, count: items.length };
      }
      if (op === "generate") {
        const messages = [{ role: "user", content: f.prompt }];
        const data =
          key === "anthropic"
            ? await send("messages", {
                model: f.model,
                messages,
                max_tokens: 1024,
              })
            : key === "ollama"
              ? await send("chat", {
                  model: f.model,
                  messages,
                  stream: false,
                  options: { num_predict: 1024 },
                })
              : await send("chat/completions", {
                  model: f.model,
                  messages,
                  max_tokens: 1024,
                });
        const text =
          key === "anthropic"
            ? data.content
                .filter((part: { type: string }) => part.type === "text")
                .map((part: { text: string }) => part.text)
                .join("\n")
            : key === "ollama"
              ? data.message.content
              : data.choices[0].message.content;
        if (typeof text !== "string" || !text.length) throw new Error();
        const result = { text, model: f.model };
        boundedJson(result);
        return result;
      }
      if (key === "elevenlabs") {
        const data = await send(
          op === "voice"
            ? "voices/" + encodeURIComponent(f.voiceId!)
            : op === "history"
              ? "history?page_size=10"
              : "voices",
        );
        if (op === "voices")
          return {
            items: data.voices
              .slice(0, 100)
              .map((v: { voice_id: string; name: string }) => ({
                id: v.voice_id,
                name: v.name,
              })),
          };
        if (op === "voice")
          return {
            id: data.voice_id,
            name: data.name,
            category: data.category,
          };
        return {
          items: data.history.map(
            (h: {
              history_item_id: string;
              voice_id: string;
              text: string;
            }) => ({
              id: h.history_item_id,
              voiceId: h.voice_id,
              text: h.text?.slice(0, 1000),
            }),
          ),
        };
      }
      if (key === "deepgram") {
        const data = await send("listen?model=nova-3&smart_format=true", {
          url: f.url,
        });
        const result = {
          text: data.results.channels[0].alternatives[0].transcript,
        };
        boundedJson(result);
        return result;
      }
      if (key === "pinecone") {
        if (op === "indexes")
          return {
            items: (await send("indexes")).indexes.map(
              (i: { name: string }) => i.name,
            ),
          };
        const { host } = await send("indexes/" + encodeURIComponent(f.index!));
        if (
          typeof host !== "string" ||
          !/^[a-z0-9.-]+\.svc\.[a-z0-9.-]+\.pinecone\.io$/i.test(host)
        )
          throw new Error();
        const data = await request({
          url: "https://" + host + "/query",
          headers,
          body: {
            vector: JSON.parse(f.vector!),
            topK: 5,
            includeMetadata: true,
          },
        });
        const result = { items: data.matches };
        boundedJson(result);
        return result;
      }
      if (op === "collections")
        return { items: (await send("collections")).result.collections };
      const data = await send(
        "collections/" + encodeURIComponent(f.collection!) + "/points/query",
        { query: JSON.parse(f.vector!), limit: 5, with_payload: true },
      );
      const result = { items: data.result.points };
      boundedJson(result);
      return result;
    },
  );
}
export const intelligenceRuntimes = {
  anthropic: adapter("anthropic"),
  groq: adapter("groq"),
  mistral: adapter("mistral"),
  ollama: adapter("ollama"),
  openrouter: adapter("openrouter"),
  elevenlabs: adapter("elevenlabs"),
  deepgram: adapter("deepgram"),
  pinecone: adapter("pinecone"),
  qdrant: adapter("qdrant"),
};
