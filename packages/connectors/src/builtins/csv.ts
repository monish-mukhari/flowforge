export function parseCsv(text: string) {
  if (text.length > 64000) throw new Error("CSV exceeds 64,000 characters.");
  text = text.replace(/^\uFEFF/, "");
  if (!text) throw new Error("CSV needs a header row.");
  const rows: string[][] = [];
  let row: string[] = [],
    value = "",
    quoted = false,
    closed = false;
  const cell = () => {
    row.push(value);
    value = "";
    closed = false;
    if (row.length > 100) throw new Error("CSV supports up to 100 columns.");
  };
  const line = () => {
    cell();
    rows.push(row);
    row = [];
    if (rows.length > 1001)
      throw new Error("CSV supports up to 1,000 records.");
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          value += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else value += char;
    } else if (char === ",") cell();
    else if (char === "\r" || char === "\n") {
      line();
      if (char === "\r" && text[i + 1] === "\n") i++;
    } else if (char === '"' && !value && !closed) quoted = true;
    else {
      if (closed || char === '"') throw new Error("Malformed CSV quoting.");
      value += char;
    }
  }
  if (quoted) throw new Error("CSV has an unclosed quoted field.");
  if (row.length || value || closed || text.endsWith(",")) line();
  const headers = rows.shift()!;
  if (
    headers.some(
      (h) => !h.trim() || ["__proto__", "prototype", "constructor"].includes(h),
    ) ||
    new Set(headers).size !== headers.length
  )
    throw new Error("CSV needs unique, non-empty, non-reserved column names.");
  const items = rows.map((values) => {
    if (values.length !== headers.length)
      throw new Error("CSV rows must match the header column count.");
    return Object.fromEntries(headers.map((header, i) => [header, values[i]]));
  });
  return { items, count: items.length };
}
export function stringifyCsv(input: unknown) {
  if (
    !Array.isArray(input) ||
    input.length > 1000 ||
    !input.every((v) => v && typeof v === "object" && !Array.isArray(v))
  )
    throw new Error("Use a JSON array of up to 1,000 records.");
  const headers = [...new Set(input.flatMap(Object.keys))];
  if (
    headers.length > 100 ||
    headers.some(
      (h) => !h.trim() || ["__proto__", "prototype", "constructor"].includes(h),
    )
  )
    throw new Error("Use up to 100 non-empty, non-reserved column names.");
  const escape = (value: unknown) => {
    if (
      value !== null &&
      value !== undefined &&
      !["string", "number", "boolean"].includes(typeof value)
    )
      throw new Error(
        "CSV cells must contain text, numbers, booleans or null.",
      );
    const text = String(value ?? "");
    return !text || /[",\r\n]/.test(text)
      ? '"' + text.replace(/"/g, '""') + '"'
      : text;
  };
  const text = headers.length
    ? [
        headers,
        ...input.map((item) =>
          headers.map((h) => (Object.hasOwn(item, h) ? item[h] : "")),
        ),
      ]
        .map((row) => row.map(escape).join(","))
        .join("\r\n")
    : "";
  if (text.length > 64000) throw new Error("CSV exceeds 64,000 characters.");
  return { text, count: input.length };
}
