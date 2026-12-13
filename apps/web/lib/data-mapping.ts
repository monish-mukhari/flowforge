export type MappingSource = {
  id: string;
  label: string;
  prefix: string;
  output?: unknown;
};
export type MappingField = {
  list?: boolean;
  lastPath?: string;
  path: string;
  label: string;
  source: string;
  value: string | number | boolean;
};

// Keep generated references within the worker's scalar, dot-path grammar.
export function mappingFields(
  sources: MappingSource[],
  includeLists = false,
): MappingField[] {
  const fields: MappingField[] = [];
  const last = sources
    .filter((source) => source.prefix && source.output !== undefined)
    .at(-1);
  for (const source of sources) {
    const limit = fields.length + 1000;
    const paths = (parts: string[]) => ({
      path: [source.prefix, ...parts].filter(Boolean).join("."),
      lastPath: source === last ? "last." + parts.join(".") : undefined,
    });
    function visit(value: unknown, parts: string[], depth: number) {
      if (depth > 20 || fields.length >= limit) return;
      if (["string", "number", "boolean"].includes(typeof value)) {
        if (parts.length)
          fields.push({
            ...paths(parts),
            label: parts.join("."),
            source: source.label,
            value: value as string | number | boolean,
          });
      } else if (value && typeof value === "object") {
        if (includeLists && Array.isArray(value) && parts.length) {
          fields.push({
            ...paths(parts),
            label: parts.join("."),
            source: source.label,
            list: true,
            value: value.length + " items",
          });
        }
        for (const [key, child] of Object.entries(value)) {
          if (fields.length >= limit) break;
          if (!/^[a-zA-Z0-9_-]+$/.test(key)) continue;
          // These root keys are reserved by the execution context.
          if (
            !source.prefix &&
            !parts.length &&
            ["steps", "last"].includes(key)
          )
            continue;
          visit(child, [...parts, key], depth + 1);
        }
      }
    }
    visit(source.output, [], 0);
  }
  return fields;
}

export function insertMapping(
  value: string,
  path: string,
  start: number,
  end = start,
) {
  const reference = `{${path}}`;
  return {
    value: value.slice(0, start) + reference + value.slice(end),
    caret: start + reference.length,
  };
}

export function mappingPreview(value: string, fields: MappingField[]) {
  const missing: string[] = [];
  let mapped = false;
  const text = value.replace(
    /\{([a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*)\}/g,
    (reference, path: string) => {
      mapped = true;
      const field = fields.find(
        (item) => item.path === path || item.lastPath === path,
      );
      if (!field) {
        missing.push(path);
        return reference;
      }
      return String(field.value);
    },
  );
  return { text, missing, mapped };
}
