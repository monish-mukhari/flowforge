import type { HostActionContext, HostActionRuntime } from "../../host-types";
export async function execute(context: HostActionContext) {
  const { actionMetadata, runMetadata, parse } = context;

  const wallet = await context.solanaWallet();
  if (!wallet)
    throw new Error("Solana wallet is not configured for this account");
  if (wallet.network !== "devnet")
    throw new Error(`Unsupported Solana wallet network: ${wallet.network}`);
  const transfer = await context.sendSol(
    parse(String(actionMetadata.address ?? ""), runMetadata),
    parse(String(actionMetadata.amount ?? ""), runMetadata),
    wallet.encryptedSecretKey,
  );
  return transfer;
}
export const runtime: HostActionRuntime = {
  key: "solana",
  versions: { 1: execute },
};
