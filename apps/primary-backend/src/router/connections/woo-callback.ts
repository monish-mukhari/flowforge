import type { Router } from "express";
import { z } from "zod";
import prisma from "@repo/db/client";
import { accountProfile } from "@repo/connectors/providers/business/http";
import { storeBase } from "@repo/connectors/providers/business/stores";
import { hashState } from "./oauth-client";
import { asyncRoute, HttpError } from "../../errors";
import { saveAccount } from "./save-account";

export function registerWooCallback(router: Router) {
  router.post(
    "/oauth/woocommerce/callback",
    asyncRoute(async (req, res) => {
      const data = z
        .object({
          user_id: z.string().min(32),
          consumer_key: z.string().regex(/^ck_[a-z0-9]+$/i),
          consumer_secret: z.string().regex(/^cs_[a-z0-9]+$/i),
        })
        .parse(req.body);
      const state = await prisma.oAuthState.findUnique({
        where: { tokenHash: hashState(data.user_id) },
      });
      if (
        !state ||
        state.connectorKey !== "woocommerce" ||
        state.expiresAt <= new Date() ||
        state.consumedAt
      )
        throw new HttpError(
          400,
          "INVALID_STATE",
          "Invalid WooCommerce callback.",
        );
      const accessToken = JSON.stringify({
        base: storeBase("woocommerce"),
        grant: Buffer.from(
          data.consumer_key + ":" + data.consumer_secret,
        ).toString("base64"),
      });
      const profile = await accountProfile("woocommerce", accessToken);
      const consumed = await prisma.oAuthState.updateMany({
        where: {
          id: state.id,
          consumedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { consumedAt: new Date() },
      });
      if (!consumed.count)
        throw new HttpError(409, "STATE_USED", "Already authorized.");
      const connection = await saveAccount(
        state,
        "woocommerce",
        {
          credentials: {
            accessToken,
            refreshToken: undefined,
            tokenType: "Basic",
          },
          externalAccountId: profile.id,
          externalAccountName: profile.name,
          expiresAt: null,
          scopes: ["read"],
        },
        undefined,
      );
      await prisma.oAuthState.update({
        where: { id: state.id },
        data: {
          completedAt: new Date(),
          resultConnectionId: connection.id,
          codeVerifier: null,
        },
      });
      res.status(200).json({ ok: true });
    }),
  );
}
