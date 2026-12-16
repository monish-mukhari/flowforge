import { Router } from "express";
import { z } from "zod";
import { OAuth2Client } from "google-auth-library";
import prisma from "@repo/db/client";
import { asyncRoute, HttpError } from "../../errors";
import { authMiddleware } from "../../middleware";
import {
  createSession,
  hashOpaqueToken,
  newOpaqueToken,
  verifyPassword,
} from "../../auth";
import { config } from "../../config";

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
      const { action, password } = z
        .object({
          action: z.enum(["link", "unlink", "key"]),
          password: z.string().min(1).max(256),
        })
        .parse(req.body);
      const user = await prisma.user.findUniqueOrThrow({
        where: { id: userId },
      });
      if (!(await verifyPassword(user.passwordHash, password)))
        throw new HttpError(403, "PASSWORD", "Check your password.");
      await prisma.accountSecurity.upsert({
        where: { userId },
        create: { userId },
        update: {},
      });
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
