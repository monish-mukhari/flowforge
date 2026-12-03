import type { ChangeEvent } from "react";

export function FormField({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  hint,
}: {
  label: string;
  value: string;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  type?: string;
  placeholder: string;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-medium">{label}</span>
      <input
        required
        value={value}
        onChange={onChange}
        type={type}
        placeholder={placeholder}
        className="w-full rounded-lg border border-border-strong bg-surface px-4 py-3.5 outline-none transition focus:border-accent focus:ring-4 focus:ring-accent-soft"
      />
      {hint && (
        <span className="mt-1.5 block text-xs text-subtle">{hint}</span>
      )}
    </label>
  );
}
