import { Router } from "express";
import { authMiddleware } from "../middleware";
import {
  ForgotPasswordSchema,
  ResetPasswordSchema,
  SignupSchema,
  SigninSchema,
  TokenSchema,
  ProfileUpdateSchema,
  ChangePasswordSchema,
} from "../types";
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
} from "../auth";
import { asyncRoute, HttpError } from "../errors";
import { sendPasswordResetEmail, sendVerificationEmail } from "../mail";
import { config } from "../config";
import { Connection, PublicKey } from "@solana/web3.js";
import { createEncryptedWallet } from "../solana-wallet";
import { randomBytes } from "node:crypto";

const router = Router();

router.post(
  "/signup",
  asyncRoute(async (req, res) => {
    const data = SignupSchema.parse(req.body);
    const existing = await prisma.user.findUnique({
      where: { email: data.username },
      select: { id: true, email: true, emailVerifiedAt: true },
    });
    if (
      existing &&
      (!config.REQUIRE_EMAIL_VERIFICATION || existing.emailVerifiedAt)
    )
      throw new HttpError(
        409,
        "ACCOUNT_EXISTS",
        "An account with this email already exists",
      );
    const verificationToken = config.REQUIRE_EMAIL_VERIFICATION
      ? newOpaqueToken()
      : undefined;
    const verificationTokenData = verificationToken
      ? {
          tokenHash: hashOpaqueToken(verificationToken),
          expiresAt: new Date(Date.now() + 24 * 60 * 60_000),
        }
      : undefined;
    const user = existing
      ? await prisma.user.update({
          where: { id: existing.id },
          data: {
            name: data.name,
            passwordHash: await hashPassword(data.password),
            ...(verificationTokenData
              ? {
                  emailVerificationTokens: {
                    deleteMany: {},
                    create: verificationTokenData,
                  },
                }
              : {
                  emailVerifiedAt: new Date(),
                  emailVerificationTokens: { deleteMany: {} },
                }),
          },
        })
      : await prisma.user.create({
          data: {
            name: data.name,
            email: data.username,
            passwordHash: await hashPassword(data.password),
            ...(verificationTokenData
              ? {
                  emailVerificationTokens: {
                    create: verificationTokenData,
                  },
                }
              : { emailVerifiedAt: new Date() }),
          },
        });
    if (!existing) {
      const slug = `${data.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")}-${randomBytes(3).toString("hex")}`;
      await prisma.$transaction(async (tx) => {
        const organization = await tx.organization.create({
          data: { name: `${data.name}'s workspace`, slug, ownerId: user.id },
        });
        await tx.organizationMember.create({
          data: {
            organizationId: organization.id,
            userId: user.id,
            role: "OWNER",
          },
        });
      });
    }
    if (verificationToken)
      await sendVerificationEmail(user.email, verificationToken);
    return res.status(201).json({
      message: config.REQUIRE_EMAIL_VERIFICATION
        ? "Please verify your account by checking your email"
        : "Account created. You can now sign in.",
    });
  }),
);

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
    await createSession(res, user.id);
    return res.json({
      user: { id: user.id, name: user.name, email: user.email },
    });
  }),
);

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
        where: { refreshTokenHash: hashOpaqueToken(rawToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    clearAuthCookies(res);
    return res.status(204).send();
  }),
);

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
      prisma.passwordResetToken.deleteMany({ where: { userId: req.userId! } }),
    ]);
    res.json({
      message: "Password changed. Your other sessions have been signed out.",
    });
  }),
);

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

export const userRouter = router;
