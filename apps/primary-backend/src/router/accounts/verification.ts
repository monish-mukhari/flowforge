import { Router } from "express";
import { TokenSchema } from "../../types";
import prisma from "@repo/db/client";
import { hashOpaqueToken } from "../../auth";
import { asyncRoute, HttpError } from "../../errors";

export function registerVerification(router: Router) {
  router.post(
    "/verify-email",
    asyncRoute(async (req, res) => {
      const { token } = TokenSchema.parse(req.body);
      const record = await prisma.emailVerificationToken.findUnique({
        where: { tokenHash: hashOpaqueToken(token) },
      });
      if (!record || record.expiresAt <= new Date())
        throw new HttpError(
          400,
          "INVALID_TOKEN",
          "Verification link is invalid or expired",
        );
      await prisma.$transaction([
        prisma.user.update({
          where: { id: record.userId },
          data: { emailVerifiedAt: new Date() },
        }),
        prisma.emailVerificationToken.deleteMany({
          where: { userId: record.userId },
        }),
      ]);
      return res.json({ message: "Email verified. You can now sign in." });
    }),
  );
}
