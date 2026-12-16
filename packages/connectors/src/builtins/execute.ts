import { createHash, randomUUID } from "node:crypto";
import type { HostActionRuntime, ActionContext } from "../host-types";
import { eventErrors } from "../shared/validation";
import { processDocument } from "./documents";
import { tools } from "./tools";

function atPath(input: unknown, path: string): unknown {
  let current = input;
  for (const key of path.split(".")) {
    if (
      !current ||
      typeof current !== "object" ||
      !Object.hasOwn(current, key) ||
      (Array.isArray(current) && !/^\d+$/.test(key))
    )
      throw new Error("Missing field: " + path);
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}
function readList(raw: string, ctx: ActionContext): unknown[] {
  const path = /^\{([\w-]+(?:\.[\w-]+)*)\}$/.exec(raw.trim())?.[1];
  const mapped = path ? atPath(ctx.runMetadata, path) : undefined;
  let items: unknown;
  if (Array.isArray(mapped)) items = mapped;
  else {
    const value = ctx.parse(raw, ctx.runMetadata);
    if (value.trimStart().startsWith("[")) {
      try {
        items = JSON.parse(value);
      } catch {
        throw new Error("Enter a valid JSON list or one item per line.");
      }
    } else items = value.split(/\r?\n/).filter((line) => line.trim());
  }
  if (!Array.isArray(items) || items.length > 1000)
    throw new Error("Use a list of up to 1,000 items.");
  return items;
}
function scalar(value: unknown) {
  if (
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  )
    return value;
  throw new Error("Choose a text, number or boolean field for each item.");
}
function numeric(value: unknown) {
  if (
    (typeof value !== "string" && typeof value !== "number") ||
    !String(value).trim() ||
    !Number.isFinite(Number(value))
  )
    throw new Error("Expected a finite number.");
  return Number(value);
}
function listOutput(items: unknown[]) {
  if (items.length > 1000) throw new Error("The result exceeds 1,000 items.");
  return { items, count: items.length };
}
function calculate(
  key: string,
  op: string,
  v: Record<string, string>,
  items: unknown[],
  other: unknown[],
) {
  const {
    text = "",
    separator,
    amount,
    date = "",
    value = "",
    name = "",
    find = "",
    replacement = "",
    end = "",
    target = "",
  } = v;
  switch (key) {
    case "edit-fields": {
      if (op === "boolean" && !/^(true|false)$/i.test(value.trim()))
        throw new Error("Enter true or false.");
      return {
        [name]:
          op === "number"
            ? numeric(v.value)
            : op === "boolean"
              ? value.trim().toLowerCase() === "true"
              : v.value,
      };
    }
    case "crypto":
      return op === "uuid"
        ? { uuid: randomUUID() }
        : { hash: createHash(op).update(text).digest("hex") };
    case "documents":
      return processDocument(op, text, v.pattern);
    case "text-tools": {
      if (op === "length") return { count: Array.from(text).length };
      if (op === "extract_links")
        return listOutput(text.match(/https?:\/\/[^\s<>"']+/gi) ?? []);
      if (op === "extract_numbers")
        return listOutput(text.match(/[+-]?\d+(?:\.\d+)?/g) ?? []);
      if (op === "extract_emails")
        return listOutput(
          text.match(
            /[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,189}\.[a-z]{2,63}\b/gi,
          ) ?? [],
        );
      if (op === "join") {
        const delimiter = separator || "\n";
        if (delimiter.length * (items.length - 1) > 64000)
          throw new Error("Joined text is too long.");
        return { text: items.map(scalar).join(delimiter) };
      }
      if (op === "split")
        return listOutput(text.split(separator || /\r?\n/, 1001));
      if (op === "replace") {
        const parts = text.split(find);
        if ((parts.length - 1) * replacement.length > 64000)
          throw new Error("Replacement text is too long.");
        return { text: parts.join(v.replacement) };
      }
      return {
        text:
          op === "trim"
            ? text.trim()
            : op === "uppercase"
              ? text.toUpperCase()
              : text.toLowerCase(),
      };
    }
    case "date-time": {
      const start = op === "now" ? Date.now() : Date.parse(date);
      if (op === "zone") {
        const parts = Object.fromEntries(
          new Intl.DateTimeFormat("en-GB", {
            timeZone: v.zone,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hourCycle: "h23",
          })
            .formatToParts(start)
            .map((p) => [p.type, p.value]),
        );
        return {
          date: [parts.year, parts.month, parts.day].join("-"),
          time: [parts.hour, parts.minute, parts.second].join(":"),
          zone: v.zone,
        };
      }
      if (op === "difference") {
        const seconds = (Date.parse(end) - start) / 1000;
        return { seconds, hours: seconds / 3600, days: seconds / 86400 };
      }
      const units: Record<string, number> = {
        days: 86400000,
        hours: 3600000,
        minutes: 60000,
      };
      const result = new Date(
        start + (units[op] ? numeric(amount) * units[op] : 0),
      );
      if (
        !Number.isFinite(result.valueOf()) ||
        result.getUTCFullYear() < 0 ||
        result.getUTCFullYear() > 9999
      )
        throw new Error("Date outside supported range.");
      const iso = result.toISOString();
      return {
        iso,
        date: iso.slice(0, 10),
        time: iso.slice(11, 19),
        unix: Math.floor(result.valueOf() / 1000),
      };
    }
    case "math": {
      if (op === "round")
        return { result: Number(numeric(v.left).toFixed(Number(v.places))) };
      const a = numeric(v.left),
        b = numeric(v.right);
      return {
        result: numeric(
          op === "add"
            ? a + b
            : op === "percentage"
              ? numeric((a / 100) * b)
              : op === "subtract"
                ? a - b
                : op === "multiply"
                  ? a * b
                  : a / b,
        ),
      };
    }
    case "limit":
      return listOutput(
        op === "first"
          ? items.slice(0, Number(v.limit))
          : items.slice(-Number(v.limit)),
      );
    case "compare-lists": {
      const first = new Set(items.map(scalar)),
        second = new Set(other.map(scalar));
      return listOutput(
        op === "only_second"
          ? [...second].filter((x) => !first.has(x))
          : [...first].filter((x) => second.has(x) === (op === "common")),
      );
    }
  }
  if (op === "append") return listOutput([...items, ...other]);
  if (op === "count") return { result: items.length, count: items.length };
  const values = items.map((item) =>
    scalar(v.column ? atPath(item, v.column) : item),
  );
  if (op === "collect") return listOutput(values);
  if (key === "sort") {
    const order = op === "ascending" ? 1 : -1;
    const collator = new Intl.Collator("en", { numeric: true });
    const allNumeric = values.every(
      (x) =>
        typeof x !== "boolean" &&
        String(x).trim() &&
        Number.isFinite(Number(x)),
    );
    return listOutput(
      items
        .map((item, i) => ({ item, x: values[i] }))
        .sort(
          (a, b) =>
            order *
            (allNumeric
              ? Number(a.x) - Number(b.x)
              : collator.compare(String(a.x), String(b.x))),
        )
        .map((row) => row.item),
    );
  }
  if (key === "remove-duplicates") {
    const seen = new Set();
    return listOutput(
      items.filter((_, i) => {
        const x = values[i];
        if (seen.has(x)) return false;
        seen.add(x);
        return true;
      }),
    );
  }
  if (key === "filter-list") {
    return listOutput(
      items.filter((_, i) => {
        const x = values[i];
        if (op === "equals") return String(x) === v.target;
        if (op === "contains") return String(x).includes(target);
        return op === "above"
          ? numeric(x) > numeric(v.target)
          : numeric(x) < numeric(v.target);
      }),
    );
  }
  if (key === "summarize") {
    const count = values.length;
    if (op === "unique_count") return { result: new Set(values).size, count };
    if (!count && op !== "sum")
      throw new Error("This calculation needs at least one item.");
    const numbers = values.map(numeric);
    const total = numbers.reduce((sum, x) => sum + x, 0);
    return {
      count,
      result: numeric(
        op === "maximum"
          ? Math.max(...numbers)
          : op === "minimum"
            ? Math.min(...numbers)
            : op === "average"
              ? total / count
              : total,
      ),
    };
  }
  throw new Error("Unsupported operation.");
}
export const toolRuntimes: HostActionRuntime[] = tools.map((tool) => ({
  key: tool.key,
  versions: {
    1: async (ctx) => {
      const raw = tool.schema.parse(ctx.actionMetadata);
      const event = tool.actions!.find((e) => e.value === raw.event)!;
      const values: Record<string, string> = {};
      const lists: Record<string, unknown[]> = {};
      for (const field of event.fields) {
        const value = String(raw[field.key] ?? "");
        if (field.acceptsList) {
          lists[field.key] = readList(value, ctx);
          values[field.key] = JSON.stringify(lists[field.key]);
        } else values[field.key] = ctx.parse(value, ctx.runMetadata);
      }
      const errors = eventErrors(
        tool.actions!,
        { ...values, event: event.value },
        true,
        tool.validation,
        "",
        false,
      );
      if (errors.length) throw new Error(errors.join(" "));
      const result = await calculate(
        tool.key,
        event.value,
        values,
        lists.items ?? [],
        lists.other ?? [],
      );
      if (JSON.stringify(result).length > 64000)
        throw new Error("Result exceeds 64,000 characters.");
      return result;
    },
  },
}));
