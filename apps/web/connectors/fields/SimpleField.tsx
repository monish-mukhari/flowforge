"use client";
import type { EventField } from "@repo/connectors/types";
import { Select } from "../../components/Select";
import { MappingInput } from "../../components/DataMapping";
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
    <div className="block">
      {label}
      <MappingInput
        acceptsList={field.acceptsList}
        label={field.label}
        value={value}
        onChange={onChange}
        multiline={field.type === "textarea"}
        inputMode={field.type === "number" ? "numeric" : undefined}
        placeholder={field.placeholder}
        className={`${style} ${field.type === "textarea" ? "max-h-60 resize-y" : ""}`}
      />
    </div>
  );
}
