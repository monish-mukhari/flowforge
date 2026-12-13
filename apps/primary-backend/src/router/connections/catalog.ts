import { Router } from "express";
import prisma from "@repo/db/client";
import { asyncRoute } from "../../errors";
import { authMiddleware } from "../../middleware";
import {
  connectorRegistry,
  publicConnectorContract,
} from "../../connectors/registry";
import { configuredClient } from "./oauth-client";
import { publicConnection } from "./public-connection";

export function registerConnectionCatalog(router: Router) {
  router.get(
    "/catalog",
    authMiddleware,
    asyncRoute(async (_req, res) => {
      res.json({
        connectors: connectorRegistry.map((connector) => ({
          ...publicConnectorContract(connector),
          oauthConfigured: connector.oauthProvider
            ? Boolean(configuredClient(connector.oauthProvider))
            : undefined,
        })),
      });
    }),
  );

  router.get(
    "/",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const connections = await prisma.appConnection.findMany({
        where: {
          OR: [
            { userId: req.userId! },
            { organization: { members: { some: { userId: req.userId! } } } },
          ],
        },
        include: { organization: { select: { id: true, name: true } } },
        orderBy: { updatedAt: "desc" },
      });
      res.json({
        connections: connections.map((connection) => ({
          ...publicConnection(connection),
          owned: connection.userId === req.userId!,
        })),
      });
    }),
  );
}
