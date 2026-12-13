import { Router } from "express";
import { z } from "zod";
import prisma from "@repo/db/client";
import { asyncRoute, HttpError } from "../../errors";
import { authMiddleware } from "../../middleware";

export function registerOAuthResult(router: Router) {
  router.get(
    "/oauth/result/:flowId",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const flowId = z.string().uuid().parse(req.params.flowId);
      const state = await prisma.oAuthState.findFirst({
        where: {
          id: flowId,
          userId: req.userId!,
          popup: true,
          expiresAt: { gt: new Date() },
        },
      });
      if (!state)
        throw new HttpError(
          404,
          "OAUTH_FLOW_EXPIRED",
          "Sign-in expired. Please try connecting again.",
        );
      res.setHeader("Cache-Control", "no-store");
      res.json({
        complete: Boolean(state.completedAt),
        connectionId: state.resultConnectionId,
        error: state.resultError,
      });
    }),
  );
}
