import prisma from "./index";
import {
  getConnectionAccessToken,
  type OAuthConnectorKey,
} from "./connection-oauth";
export async function accessibleOAuthConnection(
  userId: number,
  connectorKey: OAuthConnectorKey,
  connectionId: unknown,
) {
  const connection =
    typeof connectionId === "string" &&
    (await prisma.appConnection.findFirst({
      where: {
        id: connectionId,
        connectorKey,
        status: { not: "REVOKED" },
        OR: [{ userId }, { organization: { members: { some: { userId } } } }],
      },
    }));
  if (!connection)
    throw new Error(`Choose an available ${connectorKey} account in Setup`);
  return connection;
}
export async function accessibleOAuthToken(
  userId: number,
  connectorKey: OAuthConnectorKey,
  connectionId: unknown,
) {
  const connection = await accessibleOAuthConnection(
    userId,
    connectorKey,
    connectionId,
  );
  return getConnectionAccessToken({
    connectionId: connection.id,
    connectorKey,
    userId: connection.userId,
  });
}
