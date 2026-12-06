export function editorErrors(metadata: Record<string, string>): string[] {
  const errors: string[] = [];
  const address = metadata.address?.trim() ?? "";
  const amount = metadata.amount?.trim() ?? "";
  if (!address) errors.push("Solana actions require a wallet address.");
  if (!amount) errors.push("Solana actions require an amount.");
  else if (!amount.includes("{") && !(Number(amount) > 0))
    errors.push("Solana amount must be positive or use a payload template.");
  return errors;
}
