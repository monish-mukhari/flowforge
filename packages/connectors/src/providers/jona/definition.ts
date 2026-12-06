import { editorErrors } from "./editor";

import type { ConnectorDefinition } from "../../types";

import { aiActionSchema } from "@repo/ai/contract";
export const jonaDefinition: ConnectorDefinition = {
  key: "ai",
  editorErrors,
  icon: { src: "/connectors/jona.svg" },
  accountFields: [],
  dependencies: {},
  provider: "jona",
  version: 1,
  name: "Jona",
  description:
    "AI by FlowForge. Summarise, classify, and create with managed credits or your own key.",
  image: "jona",
  authType: "NONE",
  fields: [
    {
      key: "tier",
      label: "Jona tier",
      type: "select",
      options: [
        { label: "Standard · 1 credit", value: "standard" },
        { label: "Prime · 3 credits", value: "prime" },
        { label: "Pro · 5 credits", value: "pro" },
        { label: "Bring your own key · 1 credit", value: "byok" },
      ],
    },
    {
      key: "instructions",
      label: "Instructions",
      type: "textarea",
      required: true,
      placeholder: "Summarise this payment failure in two sentences.",
    },
    {
      key: "input",
      label: "Input data",
      type: "textarea",
      required: true,
      placeholder: "Customer: {customer.name}. Reason: {failure.reason}",
    },
  ],
  schema: aiActionSchema,
};
