import type { HostActionRuntime, DataStoreCommand } from "../host-types";
import { eventErrors } from "../shared/validation";
import { dataStoreDefinition as definition } from "./data-store";
import { jsonValue } from "./data-values";

export const dataStoreRuntime: HostActionRuntime = {
  key: definition.key,
  versions: {
    1: async (ctx) => {
      const raw = definition.schema.parse(ctx.actionMetadata);
      const op = String(raw.event) as DataStoreCommand["op"];
      const event = definition.actions!.find((event) => event.value === op)!;
      const rendered = Object.fromEntries(
        event.fields
          .filter((field) => field.key !== "value")
          .map(({ key }) => [
            key,
            ctx.parse(String(raw[key] ?? ""), ctx.runMetadata),
          ]),
      );
      const errors = eventErrors(
        definition.actions!,
        { ...raw, ...rendered },
        true,
        definition.validation,
        "",
        false,
      );
      if (errors.length) throw new Error(errors.join(" "));
      if (!ctx.dataStore) throw new Error("Data Store storage is unavailable.");
      return ctx.dataStore({
        op,
        namespace: rendered.namespace!,
        ...(rendered.sourceId ? { sourceId: rendered.sourceId } : {}),
        ...(rendered.ttlMinutes
          ? { ttlMinutes: Number(rendered.ttlMinutes) }
          : {}),
        key: rendered.key!,
        ...(op === "set" ? { value: jsonValue(String(raw.value), ctx) } : {}),
        ...(op === "increment" ? { amount: Number(rendered.amount) } : {}),
      });
    },
  },
};
