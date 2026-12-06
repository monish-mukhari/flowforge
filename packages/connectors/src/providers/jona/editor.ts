export function editorErrors(metadata: Record<string, string>): string[] {
  const errors: string[] = [];
  if (metadata.tier === "byok" && !metadata.connectionId)
    errors.push("Choose a saved key connection for Jona BYOK.");
  if (!metadata.instructions?.trim())
    errors.push("Jona requires instructions.");
  if (!metadata.input?.trim()) errors.push("Jona requires input data.");
  if ((metadata.instructions?.length ?? 0) > 4000)
    errors.push("Jona instructions must be at most 4,000 characters.");
  if ((metadata.input?.length ?? 0) > 12000)
    errors.push("Jona input must be at most 12,000 characters.");
  return errors;
}
