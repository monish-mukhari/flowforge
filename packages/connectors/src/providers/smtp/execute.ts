import type { HostActionContext, HostActionRuntime } from "../../host-types";
export async function execute(context: HostActionContext) {
  const { actionMetadata, runMetadata, idempotencyKey, parse, sendEmail } =
    context;

  const connectionId = actionMetadata.connectionId;
  let options: Parameters<HostActionContext["sendEmail"]>[3];
  if (typeof connectionId === "string" && connectionId) {
    const credentials = await context.connectionCredentials(
      connectionId,
      "email",
    );
    options = {
      subject: actionMetadata.subject
        ? parse(String(actionMetadata.subject), runMetadata)
        : undefined,
      from: String(credentials.from),
      transport: {
        host: String(credentials.host),
        port: Number(credentials.port),
        secure: Boolean(credentials.secure),
        username: credentials.username
          ? String(credentials.username)
          : undefined,
        password: credentials.password
          ? String(credentials.password)
          : undefined,
      },
    };
  } else if (actionMetadata.subject) {
    options = { subject: parse(String(actionMetadata.subject), runMetadata) };
  }
  const result = await sendEmail(
    parse(String(actionMetadata.email ?? ""), runMetadata),
    parse(String(actionMetadata.body ?? ""), runMetadata),
    idempotencyKey,
    options,
  );
  return { messageId: result.messageId, accepted: result.accepted.length };
}
export const runtime: HostActionRuntime = {
  key: "email",
  versions: { 1: execute },
};
