import prisma from "./index";
import { getConnectionAccessToken } from "./connection-oauth";

export async function gmailConnection(userId: number, connectionId: unknown) {
  const connection =
    typeof connectionId === "string" &&
    (await prisma.appConnection.findFirst({
      where: {
        id: connectionId,
        connectorKey: "gmail",
        status: { not: "REVOKED" },
        OR: [{ userId }, { organization: { members: { some: { userId } } } }],
      },
    }));
  if (!connection)
    throw new Error("Choose an available Gmail account in Setup");
  return connection;
}

export async function gmailAccessToken(userId: number, connectionId: unknown) {
  const connection = await gmailConnection(userId, connectionId);
  return getConnectionAccessToken({
    connectionId: connection.id,
    connectorKey: "gmail",
    userId: connection.userId,
  });
}
