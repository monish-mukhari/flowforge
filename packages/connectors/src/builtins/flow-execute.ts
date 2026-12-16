import { evaluateExpression } from "./sandbox";
import type { HostActionRuntime } from "../host-types";
import { eventErrors } from "../shared/validation";
import { flow, waitDuration } from "./flow";
import { mappedValue, boundedJson, jsonValue } from "./data-values";

export const flowRuntime: HostActionRuntime = {
  key: flow.key,
  versions: {
    1: async (ctx) => {
      const raw = flow.schema.parse(ctx.actionMetadata);
      if (raw.event === "code")
        return evaluateExpression(
          String(raw.expression),
          jsonValue(String(raw.payload), ctx, true),
        );
      if (["respond", "return", "invoke"].includes(String(raw.event))) {
        const value = jsonValue(String(raw.payload), ctx, true);
        if (raw.event === "invoke") {
          if (!value || typeof value !== "object" || Array.isArray(value))
            throw new Error("Provide a JSON object.");
          const targets = String(raw.targets)
            .split(",")
            .map((id) => id.trim());
          if (
            targets.length > 4 ||
            targets.some((id) => !/^[a-f0-9-]{36}$/i.test(id))
          )
            throw new Error("Enter up to four fixed workflow IDs.");
          return { input: value, targets };
        }
        boundedJson({ value });
        return { value };
      }
      if (raw.event === "catch")
        return { matched: ctx.runMetadata.previousFailed === true };
      if (raw.event === "join") {
        const first = jsonValue(String(raw.first), ctx, true),
          second = jsonValue(String(raw.second), ctx, true);
        const bothArrays = Array.isArray(first) && Array.isArray(second);
        const bothObjects = [first, second].every(
          (v) => !!v && typeof v === "object" && !Array.isArray(v),
        );
        if (!bothArrays && !bothObjects)
          throw new Error("Choose two lists or two objects.");
        const value = bothArrays
          ? [...first, ...second]
          : { ...(first as object), ...(second as object) };
        boundedJson({ value });
        return { value };
      }
      if (raw.event === "each") {
        const items = jsonValue(String(raw.items), ctx, true);
        if (!Array.isArray(items) || items.length > 50)
          throw new Error("Map an array of up to 50 items.");
        const output = { items, count: items.length };
        boundedJson(output);
        return output;
      }
      const values: Record<string, string> = {};
      for (const [key, value] of Object.entries(raw)) {
        const rendered = ["event", "match", "unit", "operator"].includes(key)
          ? value
          : mappedValue(String(value), ctx);
        if (rendered !== null && typeof rendered === "object")
          throw new Error("Choose a single value.");
        values[key] = String(rendered);
      }
      const errors = eventErrors(
        flow.actions!,
        values,
        true,
        flow.validation,
        "",
        false,
      );
      if (errors.length) throw new Error(errors.join(" "));
      const { event, input = "", target = "", operator } = values;
      if (event === "if" || event === "filter") {
        if (
          (operator === "above" || operator === "below") &&
          ![input, target].every((v) => Number.isFinite(Number(v)))
        )
          throw new Error("Compare two finite numbers.");
        const matched =
          operator === "above"
            ? Number(input) > Number(target)
            : operator === "below"
              ? Number(input) < Number(target)
              : operator === "different"
                ? input !== target
                : operator === "contains"
                  ? input.includes(target)
                  : input === target;
        return { matched };
      }
      if (event === "approval")
        return { message: values.message, approval: true };
      if (event === "retry") return { attempts: Number(values.attempts) };
      if (event === "switch") {
        boundedJson({ value: input });
        return { value: input };
      }
      if (event === "wait" || event === "until") {
        const now = Date.now();
        const resume =
          event === "wait"
            ? now + waitDuration(values.amount!, values.unit!)
            : Date.parse(values.time!);
        if (resume - now > 365 * 86400000)
          throw new Error("Schedule up to 365 days ahead.");
        return { resumeAt: new Date(Math.max(now, resume)).toISOString() };
      }
      return { path: event };
    },
  },
};
