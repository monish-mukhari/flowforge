import { verifySecondFactor } from "./security";
import { Router } from "express";
import { SigninSchema } from "../../types";
import prisma from "@repo/db/client";
import {
  clearAuthCookies,
  cookieNames,
  createSession,
  hashOpaqueToken,
  hashPassword,
  newOpaqueToken,
  setAccessCookie,
  verifyPassword,
} from "../../auth";
import { asyncRoute, HttpError } from "../../errors";
import { config } from "../../config";

export function registerSessions(router: Router) {
  router.post(
    "/signin",
    asyncRoute(async (req, res) => {
      const data = SigninSchema.parse(req.body);
      const user = await prisma.user.findUnique({
        where: { email: data.username },
      });
      if (!user || !(await verifyPassword(user.passwordHash, data.password)))
        throw new HttpError(
          401,
          "INVALID_CREDENTIALS",
          "Email or password is incorrect",
        );
      if (config.REQUIRE_EMAIL_VERIFICATION && !user.emailVerifiedAt)
        throw new HttpError(
          403,
          "EMAIL_NOT_VERIFIED",
          "Verify your email before signing in",
        );
      if (!user.passwordHash.startsWith("$argon2"))
        await prisma.user.update({
          where: { id: user.id },
          data: { passwordHash: await hashPassword(data.password) },
        });
      await verifySecondFactor(user.id, req.body.otp);
      await createSession(res, user.id);
      return res.json({
        user: { id: user.id, name: user.name, email: user.email },
      });
    }),
  );
  router.post(
    "/refresh",
    asyncRoute(async (req, res) => {
      const rawToken = req.cookies?.[cookieNames.refreshCookie];
      if (!rawToken)
        throw new HttpError(
          401,
          "INVALID_REFRESH_TOKEN",
          "Refresh token is missing",
        );
      const session = await prisma.authSession.findUnique({
        where: { refreshTokenHash: hashOpaqueToken(rawToken) },
      });
      if (!session || session.revokedAt || session.expiresAt <= new Date()) {
        clearAuthCookies(res);
        throw new HttpError(
          401,
          "INVALID_REFRESH_TOKEN",
          "Refresh token is invalid or expired",
        );
      }
      const nextToken = newOpaqueToken();
      await prisma.authSession.update({
        where: { id: session.id },
        data: { refreshTokenHash: hashOpaqueToken(nextToken) },
      });
      setAccessCookie(res, session.userId, session.id);
      res.cookie(cookieNames.refreshCookie, nextToken, {
        httpOnly: true,
        secure: config.COOKIE_SECURE,
        sameSite: "strict",
        maxAge: Math.max(0, session.expiresAt.getTime() - Date.now()),
        path: "/api/v1/user",
      });
      return res.status(204).send();
    }),
  );

  router.post(
    "/logout",
    asyncRoute(async (req, res) => {
      const rawToken = req.cookies?.[cookieNames.refreshCookie];
      if (rawToken)
        await prisma.authSession.updateMany({
          where: {
            refreshTokenHash: hashOpaqueToken(rawToken),
            revokedAt: null,
          },
          data: { revokedAt: new Date() },
        });
      clearAuthCookies(res);
      return res.status(204).send();
    }),
  );
}
