import prisma from "./index";
import { decryptConnectionCredentials } from "./connection-crypto";

export async function pollingAuthentication(
  userId: number,
  connectionId: unknown,
): Promise<Record<string, string>> {
  if (!connectionId) return {};
  if (typeof connectionId !== "string")
    throw new Error("Choose an HTTP connection");
  const connection = await prisma.appConnection.findFirst({
    where: {
      id: connectionId,
      connectorKey: "http",
      status: { not: "REVOKED" },
      OR: [{ userId }, { organization: { members: { some: { userId } } } }],
    },
  });
  if (!connection) throw new Error("The saved HTTP connection is unavailable");
  const credentials = decryptConnectionCredentials(
    connection.encryptedCredentials,
  );
  if (credentials.authType === "BEARER")
    return { authorization: `Bearer ${String(credentials.token ?? "")}` };
  if (credentials.authType === "BASIC")
    return {
      authorization: `Basic ${Buffer.from(`${String(credentials.username ?? "")}:${String(credentials.password ?? "")}`).toString("base64")}`,
    };
  if (credentials.authType === "API_KEY") {
    const name = String(credentials.headerName ?? "x-api-key");
    if (
      !/^[A-Za-z0-9-]{1,100}$/.test(name) ||
      /^(host|content-length|connection|cookie)$/i.test(name)
    )
      throw new Error("The saved authentication header is not supported");
    return { [name]: String(credentials.apiKey ?? "") };
  }
  return {};
}
