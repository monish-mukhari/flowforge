"use client";
import { useEffect, useState } from "react";
import { api, getErrorMessage } from "../../../lib/api";
import { SimpleField } from "../../fields/SimpleField";
export function SheetRowFields({
  metadata,
  onChange,
}: {
  metadata: Record<string, string>;
  onChange: (value: Record<string, string>) => void;
}) {
  const [columns, setColumns] = useState<{ value: string; label: string }[]>(
      [],
    ),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0);
  const [advanced, setAdvanced] = useState(
    Boolean(metadata.range && !metadata.sheetId),
  );
  let values: unknown[] = [];
  try {
    const parsed = JSON.parse(metadata.values || "[]");
    if (Array.isArray(parsed)) values = parsed;
  } catch {
    /* Advanced input can be edited while incomplete. */
  }
  useEffect(() => {
    let active = true;
    setColumns([]);
    setError("");
    if (!metadata.connectionId || !metadata.spreadsheetId || !metadata.sheetId)
      return;
    setBusy(true);
    void api
      .get(`/api/v1/connections/${metadata.connectionId}/options`, {
        params: {
          resource: "columns",
          spreadsheetId: metadata.spreadsheetId,
          sheetId: metadata.sheetId,
        },
      })
      .then((response) => {
        if (active) setColumns(response.data.options);
      })
      .catch((error) => {
        if (active) setError(getErrorMessage(error));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [
    metadata.connectionId,
    metadata.spreadsheetId,
    metadata.sheetId,
    revision,
  ]);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium">
          Row values <span className="text-accent">*</span>
        </span>
        <button
          type="button"
          onClick={() => setAdvanced((value) => !value)}
          className="text-xs text-accent underline"
        >
          {advanced ? "Map column fields" : "Use JSON array"}
        </button>
      </div>
      {advanced ? (
        <SimpleField
          field={{
            key: "values",
            label: "Row values (JSON array)",
            type: "textarea",
            required: true,
            placeholder: '["{customer.name}", "{customer.email}"]',
          }}
          value={metadata.values || ""}
          onChange={(value) =>
            onChange({ ...metadata, values: value, columnHeaders: "" })
          }
        />
      ) : (
        <>
          {columns.map((column, index) => (
            <SimpleField
              key={column.value}
              field={{
                key: column.value,
                label: column.label,
                placeholder: "Enter a value or map data from an earlier step",
              }}
              value={String(values[index] ?? "")}
              onChange={(value) => {
                const next = Array.from(
                  { length: columns.length },
                  (_, offset) => values[offset] ?? "",
                );
                next[index] = value;
                onChange({
                  ...metadata,
                  values: JSON.stringify(next),
                  columnHeaders: JSON.stringify(
                    columns.map((item) => item.label),
                  ),
                });
              }}
            />
          ))}
          {busy && (
            <p role="status" className="text-xs text-secondary">
              Loading column fields…
            </p>
          )}
          {!busy && !columns.length && !error && (
            <p className="text-xs text-secondary">
              Choose a worksheet with headers in row 1, or use a JSON array.
            </p>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => setRevision((value) => value + 1)}
            className="text-xs text-accent underline disabled:opacity-50"
          >
            Refresh column fields
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
