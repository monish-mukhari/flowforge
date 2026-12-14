import { ACTION_CATALOG } from "@repo/connectors/catalog";
import { oauthProviders } from "@repo/connectors/credentials";
import { z } from "zod";

export const idSchema = z.object({ connectionId: z.string().uuid() });
export const createSchema = z.discriminatedUnion("connectorKey", [
  z.object({
    connectorKey: z.literal("ai"),
    name: z.string().trim().min(1).max(120),
    credentials: z
      .object({
        provider: z.enum(["gemini", "openai"]),
        apiKey: z.string().trim().min(10).max(4000),
      })
      .strict(),
  }),
  z.object({
    connectorKey: z.literal("email"),
    name: z.string().trim().min(1).max(120),
    credentials: z.object({
      host: z.string().trim().min(1).max(255),
      port: z.coerce.number().int().min(1).max(65535),
      secure: z.boolean().default(false),
      username: z.string().max(255).optional(),
      password: z.string().max(1000).optional(),
      from: z.string().email().max(254),
    }),
  }),
  z.object({
    connectorKey: z.literal("http"),
    name: z.string().trim().min(1).max(120),
    credentials: z.object({
      authType: z.enum(["NONE", "BEARER", "API_KEY", "BASIC"]),
      token: z.string().max(4000).optional(),
      headerName: z
        .string()
        .regex(/^[A-Za-z0-9-]+$/)
        .max(100)
        .optional(),
      apiKey: z.string().max(4000).optional(),
      username: z.string().max(1000).optional(),
      password: z.string().max(4000).optional(),
    }),
  }),
]);
export const providerSchema = z.object({
  provider: z.enum(oauthProviders),
});
export const callbackSchema = z.object({
  state: z.string().min(32),
  code: z.string().min(1).optional(),
  error: z.string().optional(),
});
export const oauthStartSchema = z
  .object({
    clientId: z.string().trim().min(1).max(1000).optional(),
    clientSecret: z.string().trim().min(1).max(4000).optional(),
    botToken: z
      .string()
      .trim()
      .regex(/^\d+:[\w-]+$/)
      .optional(),
    popup: z.boolean().default(false),
    requiredScopes: z
      .array(z.string())
      .max(20)
      .default([])
      .refine(
        (values) =>
          values.every((value) =>
            Object.values(ACTION_CATALOG)
              .flatMap((events) => events.flatMap((event) => event.scopes))
              .includes(value),
          ),
        "Unsupported permission request",
      ),
    reconnectConnectionId: z.string().uuid().optional(),
  })
  .refine((value) => Boolean(value.clientId) === Boolean(value.clientSecret), {
    message: "Client ID and client secret must be provided together",
  });
