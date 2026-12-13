import { Router } from "express";
import { authMiddleware } from "../../middleware";
import prisma from "@repo/db/client";
import { asyncRoute } from "../../errors";
import { Connection, PublicKey } from "@solana/web3.js";
import { createEncryptedWallet } from "../../solana-wallet";

export function registerWallet(router: Router) {
  router.get(
    "/solana-wallet",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const wallet = await prisma.solanaWallet.findUnique({
        where: { userId: req.userId! },
        select: { publicKey: true, network: true },
      });
      if (!wallet) return res.json({ wallet: null });
      let balanceSol = 0;
      try {
        const connection = new Connection(
          process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com",
          "confirmed",
        );
        balanceSol =
          (await connection.getBalance(new PublicKey(wallet.publicKey))) /
          1_000_000_000;
      } catch {
        // Wallet identity remains available if the RPC is temporarily unavailable.
      }
      return res.json({ wallet: { ...wallet, balanceSol } });
    }),
  );

  router.post(
    "/solana-wallet",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const generated = createEncryptedWallet();
      const wallet = await prisma.solanaWallet.upsert({
        where: { userId: req.userId! },
        create: { userId: req.userId!, ...generated, network: "devnet" },
        update: {},
        select: { publicKey: true, network: true },
      });
      return res.status(200).json({ wallet });
    }),
  );
}
