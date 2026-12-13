import { Router } from "express";
import { authMiddleware } from "../../middleware";
import { ProfileUpdateSchema } from "../../types";
import prisma from "@repo/db/client";
import { asyncRoute } from "../../errors";

export function registerProfile(router: Router) {
  router.get(
    "/",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const user = await prisma.user.findUnique({
        where: { id: req.userId! },
        select: { name: true, email: true, emailVerifiedAt: true },
      });
      return res.json({ user });
    }),
  );

  router.patch(
    "/profile",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { name } = ProfileUpdateSchema.parse(req.body);
      const user = await prisma.user.update({
        where: { id: req.userId! },
        data: { name },
        select: { name: true, email: true, emailVerifiedAt: true },
      });
      res.json({ user });
    }),
  );
}
