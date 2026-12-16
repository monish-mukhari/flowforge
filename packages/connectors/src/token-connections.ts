import { z } from "zod";
import { githubDefinition } from "./providers/github/definition";
import { linearDefinition } from "./providers/linear/definition";
import { todoistDefinition } from "./providers/todoist/definition";
import { telegramDefinition } from "./providers/telegram/definition";
import { discordDefinition } from "./providers/discord/definition";
import { notionDefinition } from "./providers/notion/definition";
import { aiDefinitions } from "./providers/intelligence/definition";
import { databaseDefinitions } from "./providers/database/definition";
export const tokenDefinitions = [
  githubDefinition,
  linearDefinition,
  todoistDefinition,
  telegramDefinition,
  discordDefinition,
  notionDefinition,
  ...Object.values(aiDefinitions),
  ...Object.values(databaseDefinitions),
] as const;
export type TokenApp = (typeof tokenDefinitions)[number]["key"];
export const tokenApps = tokenDefinitions.map((def) => def.key);
export function isTokenApp(key: unknown): key is TokenApp {
  return tokenApps.some((app) => app === key);
}
export function tokenCredential(key: TokenApp) {
  return tokenDefinitions.find((def) => def.key === key)!.credential;
}
export const tokenConnection = z
  .object({
    connectorKey: z.custom<TokenApp>(isTokenApp),
    name: z.string().trim().min(1).max(120),
    credentials: z
      .object({ token: z.string().trim().min(1).max(4000) })
      .strict(),
  })
  .superRefine(({ connectorKey, credentials }, ctx) => {
    const credential = tokenCredential(connectorKey);
    if (!credential.valid(credentials.token))
      ctx.addIssue({
        code: "custom",
        message: "Enter a valid " + credential.label + ".",
      });
  });
