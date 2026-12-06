"use client";
import { useState } from "react";
import { ConnectionResourceField } from "../../../components/ConnectionResourceField";
export function LabelFields({
  metadata,
  onChange,
}: {
  metadata: Record<string, string>;
  onChange: (value: Record<string, string>) => void;
}) {
  const [extra, setExtra] = useState(false);
  let selected: string[];
  try {
    selected = metadata.labelIds?.startsWith("[")
      ? JSON.parse(metadata.labelIds)
      : (metadata.labelIds || "").split(",").filter(Boolean);
    if (!Array.isArray(selected)) selected = [];
  } catch {
    selected = [];
  }
  function save(values: string[]) {
    onChange({
      ...metadata,
      labelIds: JSON.stringify(Array.from(new Set(values.filter(Boolean)))),
    });
  }
  const visible = selected.length
    ? [...selected, ...(extra ? [""] : [])]
    : [""];
  return (
    <div className="space-y-3">
      {visible.map((value, index) => (
        <div key={index} className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <ConnectionResourceField
              label={index ? `Label ${index + 1}` : "Label"}
              resource="labels"
              connectionId={metadata.connectionId}
              value={value}
              placeholder="Choose or map a label"
              onChange={(value) => {
                const next = [...selected];
                next[index] = value;
                save(next);
                setExtra(false);
              }}
            />
          </div>
          {value && (
            <button
              type="button"
              aria-label={`Remove label ${index + 1}`}
              className="mt-8 rounded border border-border px-2 py-2 text-xs"
              onClick={() =>
                save(selected.filter((_, offset) => offset !== index))
              }
            >
              ×
            </button>
          )}
        </div>
      ))}
      <button
        type="button"
        className="text-xs text-accent underline"
        onClick={() => setExtra(true)}
      >
        + Add another label
      </button>
    </div>
  );
}
