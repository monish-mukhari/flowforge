import { Router } from "express";
import { authMiddleware } from "../../middleware";
import {
  ForgotPasswordSchema,
  ResetPasswordSchema,
  ChangePasswordSchema,
} from "../../types";
import prisma from "@repo/db/client";
import {
  clearAuthCookies,
  hashOpaqueToken,
  hashPassword,
  newOpaqueToken,
  verifyPassword,
} from "../../auth";
import { asyncRoute, HttpError } from "../../errors";
import { sendPasswordResetEmail } from "../../mail";

export function registerPasswords(router: Router) {
  router.post(
    "/forgot-password",
    asyncRoute(async (req, res) => {
      const { username } = ForgotPasswordSchema.parse(req.body);
      const user = await prisma.user.findUnique({ where: { email: username } });
      if (user) {
        const token = newOpaqueToken();
        await prisma.passwordResetToken.create({
          data: {
            userId: user.id,
            tokenHash: hashOpaqueToken(token),
            expiresAt: new Date(Date.now() + 60 * 60_000),
          },
        });
        await sendPasswordResetEmail(user.email, token);
      }
      return res.json({
        message: "If that account exists, a reset link has been sent",
      });
    }),
  );

  router.post(
    "/reset-password",
    asyncRoute(async (req, res) => {
      const data = ResetPasswordSchema.parse(req.body);
      const record = await prisma.passwordResetToken.findUnique({
        where: { tokenHash: hashOpaqueToken(data.token) },
      });
      if (!record || record.usedAt || record.expiresAt <= new Date())
        throw new HttpError(
          400,
          "INVALID_TOKEN",
          "Reset link is invalid or expired",
        );
      await prisma.$transaction([
        prisma.user.update({
          where: { id: record.userId },
          data: { passwordHash: await hashPassword(data.password) },
        }),
        prisma.passwordResetToken.update({
          where: { id: record.id },
          data: { usedAt: new Date() },
        }),
        prisma.authSession.updateMany({
          where: { userId: record.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        }),
      ]);
      clearAuthCookies(res);
      return res.json({ message: "Password reset. You can now sign in." });
    }),
  );
  router.post(
    "/change-password",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { currentPassword, newPassword } = ChangePasswordSchema.parse(
        req.body,
      );
      const user = await prisma.user.findUnique({ where: { id: req.userId! } });
      if (!user || !(await verifyPassword(user.passwordHash, currentPassword)))
        throw new HttpError(
          400,
          "CURRENT_PASSWORD_INCORRECT",
          "Your current password is incorrect",
        );
      const passwordHash = await hashPassword(newPassword);
      await prisma.$transaction([
        prisma.user.update({
          where: { id: req.userId! },
          data: { passwordHash },
        }),
        prisma.authSession.updateMany({
          where: {
            userId: req.userId!,
            revokedAt: null,
            ...(req.sessionId ? { id: { not: req.sessionId } } : {}),
          },
          data: { revokedAt: new Date() },
        }),
        prisma.passwordResetToken.deleteMany({
          where: { userId: req.userId! },
        }),
      ]);
      res.json({
        message: "Password changed. Your other sessions have been signed out.",
      });
    }),
  );
}
