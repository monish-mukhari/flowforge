export function editorErrors(metadata: Record<string, string>): string[] {
  const errors: string[] = [];
  const recipient = metadata.email?.trim() ?? "";
  if (!recipient) errors.push("Email actions require a recipient.");
  else if (
    !recipient.includes("{") &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)
  )
    errors.push("Enter a valid email recipient or payload template.");
  if (!metadata.body?.trim()) errors.push("Email actions require a message.");
  return errors;
}
