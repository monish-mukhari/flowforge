import { parseFragment, type DefaultTreeAdapterMap } from "parse5";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { PDFDocument, StandardFonts } from "pdf-lib";

function htmlText(input: string) {
  const stack: DefaultTreeAdapterMap["node"][] = [parseFragment(input)];
  const parts: string[] = [];
  while (stack.length) {
    const node = stack.pop()!;
    if (["script", "style", "template", "noscript"].includes(node.nodeName))
      continue;
    if ("value" in node) parts.push(node.value);
    if ("childNodes" in node) {
      for (let index = node.childNodes.length - 1; index >= 0; index--)
        stack.push(node.childNodes[index]!);
    }
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

function xmlData(input: string) {
  if (
    /<!\s*(DOCTYPE|ENTITY)\b/i.test(input) ||
    XMLValidator.validate(input) !== true
  )
    throw new Error("Enter valid XML without DTDs or entity declarations.");
  try {
    return new XMLParser({
      ignoreAttributes: false,
      ignoreDeclaration: true,
      parseTagValue: false,
      maxNestedTags: 40,
      processEntities: false,
    }).parse(input);
  } catch {
    throw new Error("Cannot parse XML. Check the document and nesting depth.");
  }
}

async function createPdf(input: string) {
  if (input.length > 4000 || /[^\x20-\x7e\r\n\t]/.test(input))
    throw new Error(
      "PDF input must be printable ASCII up to 4,000 characters.",
    );
  const lines = input
    .replace(/\t/g, "    ")
    .split(/\r\n?|\n/)
    .flatMap((line) => line.match(/.{1,80}/g) ?? [""]);
  if (lines.length > 250) throw new Error("PDF exceeds five pages.");
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Courier);
  for (let start = 0; start < lines.length; start += 50) {
    const page = document.addPage([612, 792]);
    page.drawText(lines.slice(start, start + 50).join("\n"), {
      font,
      x: 40,
      y: 740,
      size: 11,
      lineHeight: 14,
    });
  }
  return { base64: await document.saveAsBase64(), mimeType: "application/pdf" };
}

async function matches(text: string, pattern: string) {
  if (!pattern || pattern.length > 256)
    throw new Error("Provide an RE2 pattern up to 256 characters.");
  const { RE2JS } = await import("re2js");
  let expression;
  try {
    expression = RE2JS.compile(pattern);
  } catch {
    throw new Error("Invalid or unsupported RE2 pattern.");
  }
  const matcher = expression.matcher(text);
  const items: string[] = [];
  while (matcher.find()) {
    if (items.length === 1000)
      throw new Error("The result exceeds 1,000 items.");
    items.push(matcher.group() ?? "");
  }
  return { items, count: items.length };
}

export function processDocument(op: string, text: string, pattern = "") {
  if (text.length > 64000)
    throw new Error("Document exceeds 64,000 characters.");
  switch (op) {
    case "hex": {
      const bytes = Buffer.from(text, "base64");
      if (bytes.toString("base64") !== text)
        throw new Error("Expected standard base64.");
      return { hex: bytes.toString("hex") };
    }
    case "base64": {
      if (!/^(?:[a-fA-F0-9]{2})+$/.test(text))
        throw new Error("Enter full hexadecimal bytes.");
      return { base64: Buffer.from(text, "hex").toString("base64") };
    }
    case "pdf_text":
      return readPdf(text);
    case "html":
      return { text: htmlText(text) };
    case "xml":
      return { data: xmlData(text) };
    case "pdf":
      return createPdf(text);
    case "match":
      return matches(text, pattern);
    case "encode":
      return { base64: Buffer.from(text).toString("base64") };
    case "decode": {
      const bytes = Buffer.from(text, "base64");
      if (bytes.toString("base64") !== text)
        throw new Error("Expected standard base64.");
      return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
    }
    case "records": {
      const items = text.split(/\r\n?|\n/).filter((line) => line.trim());
      if (items.length > 1000)
        throw new Error("The result exceeds 1,000 items.");
      return { items, count: items.length };
    }
    default:
      throw new Error("Unsupported document operation.");
  }
}

async function readPdf(encoded: string) {
  const bytes = Buffer.from(encoded, "base64");
  if (
    bytes.toString("base64") !== encoded ||
    bytes.subarray(0, 5).toString() !== "%PDF-"
  )
    throw new Error("Enter a base64 PDF.");
  const { getDocumentProxy } = await import("unpdf");
  const document = await getDocumentProxy(new Uint8Array(bytes), {
    useSystemFonts: false,
  });
  try {
    if (document.numPages > 50) throw new Error("Choose a PDF up to 50 pages.");
    const pages: string[] = [];
    for (let i = 1; i <= document.numPages; i++) {
      const page = await document.getPage(i);
      const content = await page.getTextContent();
      pages.push(
        content.items.map((item) => ("str" in item ? item.str : "")).join(" "),
      );
      if (pages.join("\n").length > 64000)
        throw new Error("PDF text is too large.");
    }
    return { text: pages.join("\n"), pages: pages.length };
  } finally {
    await document.loadingTask.destroy();
  }
}
