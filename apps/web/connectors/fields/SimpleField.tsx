"use client";
import type { EventField } from "@repo/connectors/types";
import { Select } from "../../components/Select";
export function SimpleField({
  field,
  value,
  onChange,
}: {
  field: EventField;
  value: string;
  onChange: (value: string) => void;
}) {
  const label = (
    <span className="mb-2 block text-xs font-medium">
      {field.label} {field.required && <span className="text-accent">*</span>}
    </span>
  );
  const style =
    "w-full rounded border border-border-strong bg-surface px-3 py-2.5 text-sm outline-none focus:border-accent";
  if (field.type === "select")
    return (
      <div>
        {label}
        <Select
          label={field.label}
          value={value}
          options={[
            { value: "", label: "Use default" },
            ...(field.options ?? []),
          ]}
          onChange={onChange}
          pairedChevron
          className="w-full"
        />
      </div>
    );
  return (
    <label className="block">
      {label}
      {field.type === "textarea" ? (
        <textarea
          rows={5}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={field.placeholder}
          className={`${style} max-h-60 resize-y`}
        />
      ) : (
        <input
          type="text"
          inputMode={field.type === "number" ? "numeric" : undefined}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={field.placeholder}
          className={style}
        />
      )}
    </label>
  );
}
