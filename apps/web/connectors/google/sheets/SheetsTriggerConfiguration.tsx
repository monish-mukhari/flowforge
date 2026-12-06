"use client";
import { ConnectionResourceField } from "../../../components/ConnectionResourceField";
export function SheetsTriggerConfiguration({
  metadata,
  onChange,
}: {
  metadata: Record<string, string>;
  onChange: (value: Record<string, string>) => void;
}) {
  const rows = ["new_row", "new_or_updated_row", "updated_row"].includes(
    metadata.event || "",
  );
  return (
    <div className="space-y-6">
      <ConnectionResourceField
        label="Spreadsheet"
        resource="spreadsheets"
        connectionId={metadata.connectionId}
        value={metadata.spreadsheetId || ""}
        placeholder="Spreadsheet ID"
        onChange={(spreadsheetId) =>
          onChange({ ...metadata, spreadsheetId, sheetId: "", watchColumn: "" })
        }
      />
      {rows && (
        <ConnectionResourceField
          label="Worksheet"
          resource="sheet-tabs"
          connectionId={metadata.connectionId}
          spreadsheetId={metadata.spreadsheetId}
          value={metadata.sheetId || ""}
          placeholder="Worksheet ID"
          onChange={(sheetId) =>
            onChange({ ...metadata, sheetId, watchColumn: "" })
          }
        />
      )}
      {["new_or_updated_row", "updated_row"].includes(metadata.event || "") && (
        <label className="block">
          <span className="mb-2 block text-xs font-medium">
            Watch column (optional, starts at 0)
          </span>
          <input
            aria-label="Watch column"
            value={metadata.watchColumn || ""}
            onChange={(event) =>
              onChange({ ...metadata, watchColumn: event.target.value })
            }
            placeholder="Leave empty to watch the entire row"
            className="w-full rounded border border-border-strong bg-surface p-3 text-sm"
          />
        </label>
      )}
      <label className="block">
        <span className="mb-2 block text-xs font-medium">
          Check every (seconds)
        </span>
        <input
          aria-label="Check every (seconds)"
          type="number"
          min={60}
          max={86400}
          value={metadata.intervalSeconds || "60"}
          onChange={(event) =>
            onChange({ ...metadata, intervalSeconds: event.target.value })
          }
          className="w-full rounded border border-border-strong bg-surface p-3 text-sm"
        />
      </label>
      <p className="text-xs leading-5 text-secondary">
        Row 1 supplies column headers. Existing rows establish the baseline when
        you publish. New-row events watch rows appended at the bottom. Keep the
        worksheet structure stable while the workflow is published. Supports
        accessible shared-drive spreadsheets.
      </p>
    </div>
  );
}
