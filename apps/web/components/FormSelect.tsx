"use client";
import { useState } from "react";
import { Select } from "./Select";

/** Uses the shared dropdown while retaining ordinary form submission. */
export function FormSelect({
  label,
  name,
  options,
  defaultValue = "",
  placeholder = "Select an option",
  required = false,
}: {
  label: string;
  name: string;
  options: { value: string; label: string }[];
  defaultValue?: string;
  placeholder?: string;
  required?: boolean;
}) {
  const [value, setValue] = useState(defaultValue);
  return (
    <div className="min-w-0 space-y-1">
      <Select
        label={label}
        value={value}
        onChange={setValue}
        options={options}
        placeholder={placeholder}
        className="w-full"
        searchable={options.length > 8}
        searchLabel={"Search " + label.toLowerCase()}
      />
      <input type="hidden" name={name} value={value} />
      {required && !value && (
        <span className="text-xs text-subtle">
          Choose an option before submitting.
        </span>
      )}
    </div>
  );
}
