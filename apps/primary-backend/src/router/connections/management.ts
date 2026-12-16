import { bindEndpoint } from "@repo/connectors/token-runtimes";
import { requireSetup } from "./setup";
import { Router } from "express";
import { oauthService, type OAuthProvider } from "@repo/connectors/credentials";
import { z } from "zod";
import prisma from "@repo/db/client";
import { encryptConnectionCredentials } from "@repo/db/connection-crypto";
import {
  ConnectionTokenError,
  revokeProviderAccess,
} from "@repo/db/connection-oauth";
import { asyncRoute, HttpError } from "../../errors";
import { authMiddleware } from "../../middleware";
import { logger } from "../../logger";
import {
  tokenConnection,
  isTokenApp,
} from "@repo/connectors/token-connections";
import { idSchema, createSchema } from "./schemas";
import { publicConnection } from "./public-connection";
import { testConnection } from "./test-connection";

export function registerConnectionManagement(router: Router) {
  router.post(
    "/:connectionId/share",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { connectionId } = idSchema.parse(req.params);
      const input = z
        .object({ organizationId: z.string().uuid() })
        .parse(req.body);
      const connection = await prisma.appConnection.findFirst({
        where: { id: connectionId, userId: req.userId! },
      });
      if (!connection)
        throw new HttpError(
          404,
          "CONNECTION_NOT_FOUND",
          "Connection not found",
        );
      const member = await prisma.organizationMember.findUnique({
        where: {
          organizationId_userId: {
            organizationId: input.organizationId,
            userId: req.userId!,
          },
        },
      });
      if (!member || !["OWNER", "ADMIN"].includes(member.role))
        throw new HttpError(
          403,
          "ROLE_REQUIRED",
          "Owner or admin access is required to share connections",
        );
      const updated = await prisma.appConnection.update({
        where: { id: connectionId },
        data: { organizationId: input.organizationId },
      });
      await prisma.auditEvent.create({
        data: {
          organizationId: input.organizationId,
          actorId: req.userId!,
          action: "connection.shared",
          resourceType: "connection",
          resourceId: connectionId,
        },
      });
      res.json({ connection: publicConnection(updated) });
    }),
  );

  router.post(
    "/",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const input = isTokenApp(req.body?.connectorKey)
        ? tokenConnection.parse(req.body)
        : createSchema.parse(req.body);
      requireSetup(input.connectorKey);
      const connection = await prisma.appConnection.create({
        data: {
          userId: req.userId!,
          connectorKey: input.connectorKey,
          name: input.name,
          encryptedCredentials: encryptConnectionCredentials(
            bindEndpoint(input.connectorKey, input.credentials),
          ),
          ...(input.connectorKey === "ai"
            ? {
                externalAccountName: input.credentials.provider,
                externalAccountId: input.credentials.provider,
              }
            : {}),
        },
      });
      res.status(201).json({ connection: publicConnection(connection) });
    }),
  );

  router.post(
    "/:connectionId/test",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { connectionId } = idSchema.parse(req.params);
      const connection = await prisma.appConnection.findFirst({
        where: { id: connectionId, userId: req.userId! },
      });
      if (!connection)
        throw new HttpError(
          404,
          "CONNECTION_NOT_FOUND",
          "Connection not found",
        );
      try {
        await testConnection(connection);
        const updated = await prisma.appConnection.update({
          where: { id: connection.id },
          data: { status: "ACTIVE", lastTestedAt: new Date(), lastError: null },
        });
        res.json({ connection: publicConnection(updated) });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Connection test failed";
        await prisma.appConnection.update({
          where: { id: connection.id },
          data: {
            status:
              error instanceof ConnectionTokenError && error.revoked
                ? "REVOKED"
                : "ERROR",
            lastTestedAt: new Date(),
            lastError: message,
          },
        });
        throw new HttpError(400, "CONNECTION_TEST_FAILED", message);
      }
    }),
  );

  router.delete(
    "/:connectionId",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { connectionId } = idSchema.parse(req.params);
      const connection = await prisma.appConnection.findFirst({
        where: { id: connectionId, userId: req.userId! },
      });
      if (!connection)
        throw new HttpError(
          404,
          "CONNECTION_NOT_FOUND",
          "Connection not found",
        );
      if (oauthService(connection.connectorKey))
        try {
          await revokeProviderAccess(
            connection.connectorKey as OAuthProvider,
            connection.encryptedCredentials,
          );
        } catch (error) {
          logger.warn(
            { err: error, connectionId, connectorKey: connection.connectorKey },
            "provider token revocation failed; removing local credentials",
          );
        }
      await prisma.appConnection.delete({ where: { id: connection.id } });
      res.status(204).send();
    }),
  );
}
