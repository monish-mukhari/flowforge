import { Router } from "express";
import { z } from "zod";
import { Secret, TOTP } from "otpauth";
import { OAuth2Client } from "google-auth-library";
import prisma from "@repo/db/client";
import {
  decryptConnectionCredentials,
  encryptConnectionCredentials,
} from "@repo/db/connection-crypto";
import { asyncRoute, HttpError } from "../../errors";
import { authMiddleware } from "../../middleware";
import {
  createSession,
  hashOpaqueToken,
  newOpaqueToken,
  verifyPassword,
} from "../../auth";
import { config } from "../../config";

function authenticator(secret: string) {
  return new TOTP({
    issuer: "FlowForge",
    label: "FlowForge",
    secret: Secret.fromBase32(secret),
    period: 30,
    digits: 6,
  });
}
function counter(encrypted: string, input: unknown) {
  const { secret } = decryptConnectionCredentials(encrypted);
  const timestamp = Date.now();
  const delta =
    typeof input === "string" && /^\d{6}$/.test(input)
      ? authenticator(String(secret)).validate({
          token: input,
          timestamp,
          window: 1,
        })
      : null;
  if (delta === null)
    throw new HttpError(
      403,
      "OTP_REQUIRED",
      "Enter a current authenticator code.",
    );
  return BigInt(Math.floor(timestamp / 30000) + delta);
}

export async function verifySecondFactor(userId: number, input: unknown) {
  const record = await prisma.accountSecurity.findUnique({ where: { userId } });
  if (!record?.otp) return;
  const step = counter(record.otp, input);
  const updated = await prisma.accountSecurity.updateMany({
    where: {
      userId,
      otp: record.otp,
      OR: [{ lastCounter: null }, { lastCounter: { lt: step } }],
    },
    data: { lastCounter: step },
  });
  if (!updated.count)
    throw new HttpError(
      403,
      "OTP_REUSED",
      "Wait for a fresh authenticator code.",
    );
}

async function googleSubject(body: unknown) {
  const { code, verifier } = z
    .object({
      code: z.string().min(1).max(4096),
      verifier: z.string().regex(/^[a-zA-Z0-9_-]{43,128}$/),
    })
    .parse(body);
  if (!config.GOOGLE_CLIENT_ID || !config.GOOGLE_CLIENT_SECRET)
    throw new HttpError(503, "GOOGLE_DISABLED", "Google login is unavailable.");
  const client = new OAuth2Client(
    config.GOOGLE_CLIENT_ID,
    config.GOOGLE_CLIENT_SECRET,
    config.APP_PUBLIC_URL + "/login",
  );
  try {
    const { tokens } = await client.getToken({ code, codeVerifier: verifier });
    if (!tokens.id_token) throw new Error();
    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: config.GOOGLE_CLIENT_ID,
    });
    const identity = ticket.getPayload();
    if (!identity?.email_verified || !identity.sub) throw new Error();
    return identity.sub;
  } catch {
    throw new HttpError(
      403,
      "GOOGLE_DENIED",
      "Could not verify Google sign-in. Start again.",
    );
  }
}

export function registerSecurity(router: Router) {
  router.get("/google-client", (_req, res) => {
    res.json({
      clientId: config.GOOGLE_CLIENT_SECRET
        ? config.GOOGLE_CLIENT_ID
        : undefined,
    });
  });
  router.post(
    "/google-login",
    asyncRoute(async (req, res) => {
      const googleSubjectId = await googleSubject(req.body);
      const link = await prisma.accountSecurity.findUnique({
        where: { googleSubject: googleSubjectId },
        include: { user: { select: { emailVerifiedAt: true } } },
      });
      if (
        !link ||
        (config.REQUIRE_EMAIL_VERIFICATION && !link.user.emailVerifiedAt)
      )
        throw new HttpError(
          403,
          "NOT_LINKED",
          "Link this Google account in Workspace settings first.",
        );
      await verifySecondFactor(link.userId, req.body.otp);
      await createSession(res, link.userId);
      res.json({ ok: true });
    }),
  );
  router.get(
    "/security",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const userId = req.userId!;
      const [settings, sessions, keys] = await Promise.all([
        prisma.accountSecurity.findUnique({ where: { userId } }),
        prisma.authSession.findMany({
          where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
          select: { id: true, createdAt: true, expiresAt: true },
          orderBy: { createdAt: "desc" },
        }),
        prisma.readKey.findMany({
          where: { userId, expiresAt: { gt: new Date() } },
          select: { id: true, name: true, expiresAt: true },
        }),
      ]);
      res.set("Cache-Control", "no-store").json({
        otp: !!settings?.otp,
        google: !!settings?.googleSubject,
        keys,
        sessions: sessions.map((s) => ({
          ...s,
          current: s.id === req.sessionId,
        })),
      });
    }),
  );
  router.post(
    "/security/revoke",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { kind, id } = z
        .object({ kind: z.enum(["session", "key"]), id: z.string().uuid() })
        .parse(req.body);
      const userId = req.userId!;
      if (kind === "session")
        await prisma.authSession.updateMany({
          where: { userId, id },
          data: { revokedAt: new Date() },
        });
      else await prisma.readKey.deleteMany({ where: { userId, id } });
      res.json({ ok: true });
    }),
  );
  router.post(
    "/security",
    authMiddleware,
    asyncRoute(async (req, res) => {
      res.set("Cache-Control", "no-store");
      const userId = req.userId!;
      const { action, password, otp } = z
        .object({
          action: z.enum([
            "begin",
            "enable",
            "disable",
            "link",
            "unlink",
            "key",
          ]),
          password: z.string().min(1).max(256),
          otp: z.string().optional(),
        })
        .parse(req.body);
      const user = await prisma.user.findUniqueOrThrow({
        where: { id: userId },
      });
      if (!(await verifyPassword(user.passwordHash, password)))
        throw new HttpError(403, "PASSWORD", "Check your password.");
      const record = await prisma.accountSecurity.upsert({
        where: { userId },
        create: { userId },
        update: {},
      });
      await verifySecondFactor(userId, otp);
      if (action === "key") {
        const name = z.string().trim().min(1).max(60).parse(req.body.name);
        const key = "ff_read_" + newOpaqueToken();
        await prisma.readKey.create({
          data: {
            name,
            userId,
            digest: hashOpaqueToken(key),
            expiresAt: new Date(Date.now() + 90 * 86400000),
          },
        });
        return res.json({ key });
      }
      if (action === "link" || action === "unlink") {
        const subject =
          action === "link" ? await googleSubject(req.body) : null;
        await prisma.accountSecurity.update({
          where: { userId },
          data: { googleSubject: subject },
        });
        return res.json({ ok: true });
      }
      if (action === "begin" && !record.otp) {
        const secret = new Secret({ size: 20 }).base32;
        await prisma.accountSecurity.update({
          where: { userId },
          data: {
            pendingOtp: encryptConnectionCredentials({ secret }),
            pendingUntil: new Date(Date.now() + 600000),
          },
        });
        return res.json({ secret });
      }
      const enabling =
        action === "enable" &&
        !record.otp &&
        record.pendingOtp &&
        record.pendingUntil &&
        record.pendingUntil > new Date();
      if (!enabling && !(action === "disable" && record.otp))
        throw new HttpError(409, "OTP_STATE", "Restart authenticator setup.");
      const lastCounter = enabling ? counter(record.pendingOtp!, otp) : null;
      await prisma.$transaction(async (tx) => {
        const changed = await tx.accountSecurity.updateMany({
          where: { userId, pendingOtp: record.pendingOtp, otp: record.otp },
          data: {
            otp: enabling ? record.pendingOtp : null,
            pendingOtp: null,
            pendingUntil: null,
            lastCounter,
          },
        });
        if (!changed.count)
          throw new HttpError(
            409,
            "OTP_CHANGED",
            "Restart authenticator setup.",
          );
        await tx.authSession.updateMany({
          where: { userId, id: { not: req.sessionId }, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      });
      return res.json({ ok: true });
    }),
  );
}

export const publicApi = Router();
publicApi.get(
  "/workflows",
  asyncRoute(async (req, res) => {
    const token = req.headers.authorization?.match(
      /^Bearer (ff_read_[\w-]+)$/,
    )?.[1];
    const key =
      token &&
      (await prisma.readKey.findUnique({
        where: { digest: hashOpaqueToken(token) },
      }));
    if (!key || key.expiresAt <= new Date())
      throw new HttpError(401, "INVALID_KEY", "A valid read key is required.");
    const page = z.coerce
      .number()
      .int()
      .min(1)
      .max(10000)
      .default(1)
      .parse(req.query.page);
    const workflows = await prisma.zap.findMany({
      where: { userId: key.userId },
      select: {
        id: true,
        name: true,
        status: true,
        folder: true,
        tags: true,
        _count: { select: { zapRuns: true } },
      },
      orderBy: { id: "asc" },
      take: 50,
      skip: (page - 1) * 50,
    });
    res.set("Cache-Control", "no-store").json({ workflows, page });
  }),
);
