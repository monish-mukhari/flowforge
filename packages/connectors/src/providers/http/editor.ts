export function editorErrors(metadata: Record<string, string>): string[] {
  const errors: string[] = [];
  if (!metadata.url?.trim()) errors.push("HTTP actions require a URL.");
  else if (!metadata.url.includes("{") && !metadata.url.startsWith("https://"))
    errors.push("HTTP actions require an HTTPS URL.");
  if (!metadata.method) errors.push("HTTP actions require a method.");
  for (const field of ["headers", "body"] as const) {
    const value = metadata[field]?.trim();
    if (field === "headers" && value) {
      try {
        const headers = JSON.parse(value);
        if (
          !headers ||
          typeof headers !== "object" ||
          Array.isArray(headers) ||
          Object.values(headers).some((entry) => typeof entry !== "string")
        )
          throw new Error();
      } catch {
        errors.push("HTTP headers must be valid JSON.");
      }
    }
  }
  return errors;
}
