import { field } from "../shared/fields";
import { action } from "../shared/token-definition";
import { dataTool, dataValidation } from "./data-tools";

const identity = [
  field("namespace", "Store name", {
    help: "Stores persist between runs of this workflow. Other workflows have separate stores. Use letters, digits, underscores or hyphens (up to 64).",
  }),
  field("key", "Key", { help: "Up to 128 characters." }),
];
export const dataStoreDefinition = dataTool(
  "data-store",
  "Data Store",
  "Keep JSON values and counters between workflow runs.",
  [
    action(
      "get",
      "Get value",
      "Returns found and value; a missing key returns found=false and value=null.",
      [
        ...identity,
        field("sourceId", "Shared source workflow ID", {
          required: false,
          help: "Optional. The source owner must grant this workflow read access.",
        }),
      ],
      true,
    ),
    action(
      "set",
      "Set value",
      "Saves a JSON value. A live test updates the same store used by published workflows.",
      [
        ...identity,
        field("ttlMinutes", "Expire after minutes", {
          required: false,
          type: "number",
        }),
        field("value", "Value (JSON or mapped value)", { type: "textarea" }),
      ],
    ),
    action(
      "delete",
      "Delete value",
      "Deletes a key and returns deleted. A live test deletes real stored data.",
      identity,
    ),
    action(
      "increment",
      "Increment counter",
      "Atomically adds an amount to a number, starting from zero. Retrying the same step does not increment twice.",
      [...identity, field("amount", "Amount", { placeholder: "1" })],
    ),
  ],
  {
    ...dataValidation,
    field(item, value) {
      if (item.key === "sourceId" && !/^[a-f0-9-]{36}$/i.test(value))
        return ["Enter a source workflow ID."];
      if (item.key === "ttlMinutes" && !(Number(value) > 0))
        return ["Enter a positive duration."];
      if (item.key === "namespace" && !/^[\w-]{1,64}$/.test(value))
        return [
          "Store name must use 1–64 letters, digits, underscores or hyphens.",
        ];
      if (
        item.key === "key" &&
        (value.length > 128 || /[\x00-\x1f]/.test(value))
      )
        return ["Key must be up to 128 characters without control characters."];
      if (
        item.key === "amount" &&
        (!value.trim() || !Number.isFinite(Number(value)))
      )
        return ["Amount must be a finite number."];
      return [];
    },
  },
);
