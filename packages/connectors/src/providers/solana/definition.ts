import { editorErrors } from "./editor";
import { z } from "zod";
import type { ConnectorDefinition } from "../../types";
import { template } from "../../shared/schemas";
export const solanaDefinition: ConnectorDefinition = {
  key: "solana",
  editorErrors,
  icon: { src: "/connectors/solana-mark.svg" },
  accountFields: [],
  dependencies: {},
  provider: "solana",
  version: 1,
  name: "Solana",
  description: "Transfer SOL from the account's encrypted devnet wallet.",
  image: "solana",
  authType: "NONE",
  fields: [
    {
      key: "address",
      label: "Wallet address",
      type: "text",
      required: true,
      placeholder: "{wallet.address}",
    },
    {
      key: "amount",
      label: "Amount in SOL",
      type: "text",
      required: true,
      placeholder: "{payment.amount}",
    },
  ],
  schema: z.object({ address: template, amount: template }).passthrough(),
};
