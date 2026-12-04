import { Router } from "express";
import prisma from "@repo/db/client";
import { ensureJonaAccount } from "@repo/db/jona-credits";
import { JONA_MODELS, JONA_TIERS } from "@repo/ai/contract";
import { authMiddleware } from "../middleware";
import { asyncRoute } from "../errors";

export const jonaRouter = Router();
jonaRouter.get(
  "/",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const account = await prisma.$transaction((tx) =>
      ensureJonaAccount(tx, req.userId!),
    );
    const usage = await prisma.jonaCreditUsage.findMany({
      where: { userId: req.userId! },
      orderBy: { createdAt: "desc" },
      take: 30,
    });
    const managed = (process.env.JONA_MANAGED_PROVIDERS ?? "gemini").split(",");
    const managedTiers = (
      process.env.JONA_MANAGED_TIERS ?? "standard,prime,pro"
    ).split(",");
    res.json({
      balance: account.balance,
      starterCredits: 100,
      tiers: JONA_TIERS.map((tier) => ({
        ...tier,
        available: tier.id === "byok" || managedTiers.includes(tier.id),
      })),
      models: JONA_MODELS.map((model) => ({
        ...model,
        managed:
          managed.includes(model.provider) && managedTiers.includes(model.tier),
      })),
      usage,
    });
  }),
);
