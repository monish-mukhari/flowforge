import { Select } from "../../../components/Select";
import type { AppConnection } from "../../../lib/types";
import { MappingInput } from "../../../components/DataMapping";

export function ConnectionSelect({
  connectorKey,
  connections,
  value,
  onChange,
  optional = false,
}: {
  connectorKey: string;
  connections: AppConnection[];
  value: string;
  onChange: (value: string) => void;
  optional?: boolean;
}) {
  const matching = connections.filter(
    (connection) =>
      connection.connectorKey === connectorKey &&
      connection.status !== "REVOKED",
  );
  return (
    <label className="block">
      <span className="mb-2 block text-xs font-medium">Connection</span>
      <Select
        label="Connection"
        value={value}
        onChange={onChange}
        className="w-full"
        options={[
          {
            value: "",
            label: optional
              ? "Use default configuration"
              : "Choose a connection",
          },
          ...matching.map((connection) => ({
            value: connection.id,
            label: connection.name,
          })),
        ]}
      />
      {matching.length === 0 && (
        <a
          href="/connections"
          target="_blank"
          rel="noreferrer"
          className="mt-2 inline-block text-xs font-medium text-accent-ink hover:underline"
        >
          Create a {connectorKey} connection
        </a>
      )}
    </label>
  );
}

export function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs font-medium">{label}</span>
      <Select
        label={label}
        value={value}
        onChange={onChange}
        className="w-full"
        options={options.map((option) => ({ value: option, label: option }))}
      />
    </label>
  );
}

export function Field({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="block">
      <span className="mb-2 block text-xs font-medium">{label}</span>
      <MappingInput
        label={label}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className="w-full rounded-lg border border-border-strong px-3 py-2.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent-soft"
      />
    </div>
  );
}
export function TextArea({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="block">
      <span className="mb-2 block text-xs font-medium">{label}</span>
      <MappingInput
        label={label}
        multiline
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className="max-h-52 w-full resize-none overflow-y-auto rounded-lg border border-border-strong px-3 py-2.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent-soft"
      />
    </div>
  );
}
