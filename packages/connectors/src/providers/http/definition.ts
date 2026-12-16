import { editorErrors } from "./editor";
import { z } from "zod";
import type { ConnectorDefinition } from "../../types";
import { template, optionalConnectionId } from "../../shared/schemas";
export const httpDefinition: ConnectorDefinition = {
  key: "http",
  editorErrors,
  icon: { name: "http" },
  accountFields: [],
  dependencies: {},
  provider: "http",
  version: 1,
  name: "HTTP Request",
  description:
    "Call an external HTTPS API with optional reusable authentication.",
  image: "http",
  authType: "OPTIONAL_CONNECTION",
  fields: [
    { key: "connectionId", label: "HTTP connection", type: "connection" },
    {
      key: "method",
      label: "Method",
      type: "select",
      required: true,
      options: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"].map(
        (value) => ({
          label: value,
          value,
        }),
      ),
    },
    {
      key: "url",
      label: "HTTPS URL",
      type: "text",
      required: true,
      placeholder: "https://api.example.com/items",
    },
    {
      key: "headers",
      label: "Headers (JSON)",
      type: "textarea",
      placeholder: '{"content-type":"application/json"}',
    },
    {
      key: "body",
      label: "Body",
      type: "textarea",
      placeholder: '{"name":"{customer.name}"}',
    },
  ],
  schema: z
    .object({
      connectionId: optionalConnectionId,
      method: z.enum(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]),
      url: template,
      headers: z.string().max(20_000).optional(),
      body: z.string().max(100_000).optional(),
    })
    .passthrough(),
};
