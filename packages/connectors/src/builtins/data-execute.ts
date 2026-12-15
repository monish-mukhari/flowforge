import type { HostActionRuntime } from "../host-types";
import { eventErrors } from "../shared/validation";
import { dataTools } from "./data-tools";
import { boundedJson, jsonValue, mappedValue } from "./data-values";
import { parseCsv, stringifyCsv } from "./csv";

export const dataToolRuntimes: HostActionRuntime[] = dataTools.map((tool) => ({
  key: tool.key,
  versions: {
    1: async (ctx) => {
      const raw = tool.schema.parse(ctx.actionMetadata);
      const input = String(raw.input);
      const value =
        tool.key === "json-tools" || raw.event === "stringify"
          ? jsonValue(input, ctx, raw.event === "parse")
          : mappedValue(input, ctx);
      const errors = eventErrors(
        tool.actions!,
        {
          event: raw.event,
          input:
            tool.key === "json-tools" || raw.event === "stringify"
              ? boundedJson(value)
              : typeof value === "string"
                ? value
                : boundedJson(value),
        },
        true,
        tool.validation,
        "",
        false,
      );
      if (errors.length) throw new Error(errors.join(" "));
      const result =
        tool.key === "json-tools"
          ? raw.event === "parse"
            ? { value }
            : { text: boundedJson(value) }
          : raw.event === "parse"
            ? parseCsv(String(value))
            : stringifyCsv(value);
      boundedJson(result);
      return result;
    },
  },
}));
