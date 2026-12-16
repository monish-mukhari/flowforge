import type { Prisma } from "@prisma/client";
import prisma from "@repo/db/client";
import {
  decryptConnectionCredentials,
  encryptConnectionCredentials,
} from "@repo/db/connection-crypto";
import type { OAuthClient } from "./oauth-client";
import type { exchangeGoogle, exchangeSlack } from "./oauth-exchange";
import type { exchangeApp } from "./oauth-app-exchange";
import type { exchangeTelegram } from "./oauth-telegram";
import type { exchangeBusiness } from "./oauth-business";
import type { exchangeNotion } from "./oauth-notion";

import type { exchangeOpenRouter } from "./oauth-openrouter";
import type { exchangeTrello } from "./oauth-trello";
import type { exchangeShopify } from "./oauth-stores";
type Exchange = Awaited<
  ReturnType<
    | typeof exchangeShopify
    | typeof exchangeTrello
    | typeof exchangeGoogle
    | typeof exchangeSlack
    | typeof exchangeApp
    | typeof exchangeTelegram
    | typeof exchangeOpenRouter
    | typeof exchangeBusiness
    | typeof exchangeNotion
  >
>;

export function saveAccount(
  state: { userId: number; reconnectConnectionId: string | null },
  provider: string,
  exchanged: Exchange,
  customClient: OAuthClient | undefined,
) {
  if (!exchanged.externalAccountId)
    throw new Error("Provider did not return an account identity");
  return prisma.$transaction(async (tx) => {
    let existing;
    if (state.reconnectConnectionId) {
      await tx.$queryRaw`SELECT "id" FROM "AppConnection" WHERE "id" = ${state.reconnectConnectionId} FOR UPDATE`;
      existing = await tx.appConnection.findFirst({
        where: {
          id: state.reconnectConnectionId,
          userId: state.userId,
          connectorKey: provider,
        },
      });
      if (
        !existing ||
        existing.externalAccountId !== exchanged.externalAccountId
      )
        throw new Error("Reconnect must use the original account");
    }
    const oldCredentials = existing
      ? decryptConnectionCredentials(existing.encryptedCredentials)
      : {};
    const data = {
      encryptedCredentials: encryptConnectionCredentials({
        ...exchanged.credentials,
        refreshToken:
          exchanged.credentials.refreshToken ?? oldCredentials.refreshToken,
        ...(customClient
          ? {
              oauthClientId: customClient.clientId,
              oauthClientSecret: customClient.clientSecret,
            }
          : {}),
      }),
      externalAccountId: exchanged.externalAccountId,
      externalAccountName: exchanged.externalAccountName,
      scopes: exchanged.scopes as Prisma.InputJsonValue,
      expiresAt: exchanged.expiresAt,
      status: "ACTIVE" as const,
      lastError: null,
    };
    return existing
      ? tx.appConnection.update({ where: { id: existing.id }, data })
      : tx.appConnection.create({
          data: {
            ...data,
            userId: state.userId,
            connectorKey: provider,
            name: exchanged.externalAccountName,
          },
        });
  });
}
