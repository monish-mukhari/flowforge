import { Router } from "express";
import { SignupSchema } from "../../types";
import prisma from "@repo/db/client";
import { hashOpaqueToken, hashPassword, newOpaqueToken } from "../../auth";
import { asyncRoute, HttpError } from "../../errors";
import { sendVerificationEmail } from "../../mail";
import { config } from "../../config";
import { randomBytes } from "node:crypto";

export function registerSignUp(router: Router) {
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
}
