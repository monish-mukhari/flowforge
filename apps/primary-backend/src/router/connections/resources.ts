import { integrationRuntimeFor } from "@repo/connectors/runtime";
import { isBusiness } from "@repo/connectors/providers/business/services";
import { Router } from "express";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import prisma from "@repo/db/client";
import {
  ConnectionTokenError,
  getConnectionAccessToken,
} from "@repo/db/connection-oauth";
import { asyncRoute, HttpError } from "../../errors";
import { authMiddleware } from "../../middleware";
import {
  connectionOptions,
  connectionOptionsQuery,
} from "../../connection-options";
import { idSchema } from "./schemas";
import { publicConnection } from "./public-connection";

export function registerConnectionResources(router: Router) {
  router.patch(
    "/:connectionId",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { connectionId } = idSchema.parse(req.params);
      const { name } = z
        .object({ name: z.string().trim().min(1).max(120) })
        .strict()
        .parse(req.body);
      const updated = await prisma.appConnection.updateMany({
        where: { id: connectionId, userId: req.userId! },
        data: { name },
      });
      if (!updated.count)
        throw new HttpError(
          404,
          "CONNECTION_NOT_FOUND",
          "Connection not found",
        );
      res.json({
        connection: publicConnection(
          await prisma.appConnection.findUniqueOrThrow({
            where: { id: connectionId },
          }),
        ),
      });
    }),
  );

  router.get(
    "/:connectionId/workflows",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { connectionId } = idSchema.parse(req.params);
      const connection = await prisma.appConnection.findFirst({
        where: {
          id: connectionId,
          OR: [
            { userId: req.userId! },
            { organization: { members: { some: { userId: req.userId! } } } },
          ],
        },
      });
      if (!connection)
        throw new HttpError(
          404,
          "CONNECTION_NOT_FOUND",
          "Connection not found",
        );
      const where: Prisma.ZapWhereInput = {
        OR: [
          { userId: req.userId! },
          { organization: { members: { some: { userId: req.userId! } } } },
        ],
        AND: [
          {
            OR: [
              {
                actions: {
                  some: {
                    metadata: { path: ["connectionId"], equals: connectionId },
                  },
                },
              },
              {
                trigger: {
                  metadata: { path: ["connectionId"], equals: connectionId },
                },
              },
            ],
          },
        ],
      };
      const [workflows, count] = await Promise.all([
        prisma.zap.findMany({
          where,
          select: { id: true, name: true, status: true },
          take: 100,
          orderBy: { updatedAt: "desc" },
        }),
        prisma.zap.count({ where }),
      ]);
      res.setHeader("Cache-Control", "no-store");
      res.json({ workflows, count });
    }),
  );

  router.get(
    "/:connectionId/options",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { connectionId } = idSchema.parse(req.params);
      const query = connectionOptionsQuery.parse(req.query);
      const connection = await prisma.appConnection.findFirst({
        where: {
          id: connectionId,
          status: { not: "REVOKED" },
          OR: [
            { userId: req.userId! },
            { organization: { members: { some: { userId: req.userId! } } } },
          ],
        },
      });
      if (!connection)
        throw new HttpError(
          404,
          "CONNECTION_NOT_FOUND",
          "Active connection not found",
        );
      if (
        connection.connectorKey !== "slack" &&
        connection.connectorKey !== "google-sheets" &&
        connection.connectorKey !== "gmail" &&
        !(
          isBusiness(connection.connectorKey) &&
          integrationRuntimeFor(connection.connectorKey)?.options
        )
      )
        throw new HttpError(
          400,
          "INVALID_RESOURCE",
          "This app does not have account options",
        );
      let accessToken: string;
      try {
        accessToken = await getConnectionAccessToken({
          connectionId,
          connectorKey:
            connection.connectorKey as import("@repo/connectors/credentials").OAuthProvider,
        });
      } catch (error) {
        if (error instanceof ConnectionTokenError)
          throw new HttpError(
            400,
            "CONNECTION_RECONNECT_REQUIRED",
            "Reconnect this account in Setup, then refresh the options.",
          );
        throw error;
      }
      res.setHeader("Cache-Control", "no-store");
      res.json(
        await connectionOptions(connection.connectorKey, accessToken, query),
      );
    }),
  );
}
