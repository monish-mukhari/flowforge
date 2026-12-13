"use client";

import {
  createContext,
  useContext,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  mappingFields,
  mappingPreview,
  insertMapping,
  type MappingField,
  type MappingSource,
} from "../lib/data-mapping";
import { Icon } from "./Icon";

const MappingContext = createContext<MappingField[] | null>(null);
const dragType = "application/x-flowforge-field";

export function DataMappingProvider({
  sources,
  children,
}: {
  sources: MappingSource[];
  children: ReactNode;
}) {
  const fields = useMemo(() => mappingFields(sources, true), [sources]);
  return (
    <MappingContext.Provider value={fields}>{children}</MappingContext.Provider>
  );
}

function FieldList({
  fields,
  onSelect,
}: {
  fields: MappingField[];
  onSelect?: (path: string) => void;
}) {
  const [search, setSearch] = useState("");
  const filtered = fields.filter((field) =>
    `${field.source} ${field.label} ${field.value}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  return (
    <div className="space-y-2">
      <input
        aria-label="Search previous step fields"
        placeholder="Search fields…"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        className="w-full rounded border border-border-strong bg-surface px-3 py-2 text-xs outline-none focus:border-accent"
      />
      <div className="max-h-64 space-y-1 overflow-y-auto overscroll-contain">
        {filtered.map((field) => (
          <button
            key={field.path}
            type="button"
            draggable
            onDragStart={(event) => {
              event.stopPropagation();
              event.dataTransfer.effectAllowed = "copy";
              event.dataTransfer.setData(dragType, field.path);
              event.dataTransfer.setData("text/plain", `{${field.path}}`);
            }}
            onClick={() => onSelect?.(field.path)}
            title={`${field.source} · ${field.label}: ${String(field.value)}`}
            className="flex w-full cursor-grab items-start gap-2 rounded border border-transparent px-2 py-2 text-left hover:border-border hover:bg-surface-strong focus-visible:outline-accent active:cursor-grabbing"
          >
            <span className="mt-0.5 text-subtle">
              <Icon name="grip" size={12} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[10px] text-subtle">
                {field.source}
              </span>
              <span className="block break-all text-xs font-medium">
                {field.label}
              </span>
              <span className="block truncate text-xs text-secondary">
                {String(field.value) || "(empty text)"}
              </span>
            </span>
            <span className="text-[10px] text-subtle">
              {field.list ? "list" : typeof field.value}
            </span>
          </button>
        ))}
        {!filtered.length && (
          <p className="px-2 py-3 text-xs leading-5 text-secondary">
            {fields.length
              ? "No matching fields."
              : "Test an earlier step to load sample fields. Nested text, numbers and booleans can be mapped."}
          </p>
        )}
      </div>
    </div>
  );
}

export function PreviousStepData({
  sources,
  acceptsList,
}: {
  sources: MappingSource[];
  acceptsList?: boolean;
}) {
  const fields = (useContext(MappingContext) ?? []).filter(
    (field) => acceptsList || !field.list,
  );
  return (
    <details className="mb-5 rounded border border-border bg-surface">
      <summary className="cursor-pointer px-3 py-3 text-xs font-medium">
        Data from previous steps{" "}
        <span className="ml-1 text-subtle">({fields.length})</span>
      </summary>
      <div className="space-y-3 border-t border-border p-3 lg:fixed lg:right-[432px] lg:top-24 lg:z-40 lg:max-h-[calc(100vh-7rem)] lg:w-80 lg:overflow-y-auto lg:rounded lg:border lg:bg-surface lg:shadow-xl">
        <p className="text-xs leading-5 text-secondary">
          Drag a field into an input, or choose Insert data beside a field.
          Values shown here are samples.
        </p>
        {sources
          .filter((source) => source.output === undefined)
          .map((source) => (
            <p key={source.id} className="text-xs text-subtle">
              {source.label}: test this step to load its output.
            </p>
          ))}
        <FieldList fields={fields} />
      </div>
    </details>
  );
}

export function ListColumn({
  items,
  value,
  onChange,
  required,
}: {
  items: string;
  value: string;
  onChange: (path: string) => void;
  required?: boolean;
}) {
  const fields = useContext(MappingContext) ?? [];
  const prefix = items.trim().slice(1, -1) + ".";
  const paths = new Set<string>();
  if (
    fields.some(
      (field) => field.list && items.trim() === "{" + field.path + "}",
    )
  ) {
    for (const field of fields) {
      if (field.list || !field.path.startsWith(prefix)) continue;
      const match = /^\d+\.(.+)$/.exec(field.path.slice(prefix.length));
      if (match?.[1]) paths.add(match[1]);
    }
  }
  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium">
        Field in each item {required && <span className="text-accent">*</span>}
        <input
          value={value}
          placeholder="For example, customer.name"
          onChange={(event) => onChange(event.target.value)}
          className="mt-2 w-full rounded border border-border-strong bg-surface px-3 py-2.5 text-sm font-normal outline-none focus:border-accent"
        />
      </label>
      <div className="flex flex-wrap gap-1">
        {[...paths].slice(0, 20).map((path) => (
          <button
            key={path}
            type="button"
            aria-pressed={value === path}
            onClick={() => onChange(path)}
            className="break-all rounded border border-border px-2 py-1 text-xs hover:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent-ink"
          >
            {path}
          </button>
        ))}
      </div>
    </div>
  );
}

export function MappingInput({
  acceptsList,
  label,
  value,
  onChange,
  placeholder,
  multiline = false,
  inputMode,
  className,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  multiline?: boolean;
  inputMode?: "numeric";
  className?: string;
  maxLength?: number;
  acceptsList?: boolean;
}) {
  const allFields = useContext(MappingContext);
  const fields = allFields?.filter((field) => acceptsList || !field.list);
  const id = useId();
  const ref = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const selection = useRef<{ start: number; end: number } | null>(null);
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const preview = mappingPreview(value, fields ?? []);
  function insert(path: string) {
    if (!fields?.some((field) => field.path === path)) return;
    const start = selection.current?.start ?? value.length;
    const end = selection.current?.end ?? start;
    const wholeList = fields.some(
      (field) =>
        field.list &&
        (field.path === path || value.trim() === "{" + field.path + "}"),
    );
    const next = wholeList
      ? insertMapping("", path, 0)
      : insertMapping(value, path, start, end);
    if (maxLength && next.value.length > maxLength) return;
    onChange(next.value);
    setOpen(false);
    selection.current = { start: next.caret, end: next.caret };
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(next.caret, next.caret);
    });
  }
  const props = {
    id,
    value,
    placeholder,
    maxLength,
    "aria-label": label,
    "aria-describedby": fields && preview.mapped ? `${id}-preview` : undefined,
    onChange: (
      event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => onChange(event.target.value),
    onSelect: (
      event: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => {
      selection.current = {
        start: event.currentTarget.selectionStart ?? value.length,
        end: event.currentTarget.selectionEnd ?? value.length,
      };
    },
    onBlur: (
      event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => {
      selection.current = {
        start: event.currentTarget.selectionStart ?? value.length,
        end: event.currentTarget.selectionEnd ?? value.length,
      };
    },
    onDragOver: (event: React.DragEvent) => {
      if (!fields || !event.dataTransfer.types.includes(dragType)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "copy";
      setDragging(true);
    },
    onDragLeave: () => setDragging(false),
    onDrop: (event: React.DragEvent) => {
      setDragging(false);
      if (!fields || !event.dataTransfer.types.includes(dragType)) return;
      event.preventDefault();
      event.stopPropagation();
      insert(event.dataTransfer.getData(dragType));
    },
    className: `${className ?? "w-full rounded border border-border-strong bg-surface px-3 py-2.5 text-sm outline-none focus:border-accent"} ${dragging ? "border-accent ring-2 ring-accent-soft" : ""}`,
  };
  return (
    <div
      className="min-w-0 space-y-2"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setOpen(false);
          ref.current?.focus();
        }
      }}
    >
      {multiline ? (
        <textarea
          {...props}
          ref={(element) => {
            ref.current = element;
          }}
          rows={5}
        />
      ) : (
        <input
          {...props}
          ref={(element) => {
            ref.current = element;
          }}
          type="text"
          inputMode={inputMode}
        />
      )}
      {fields && (
        <>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={`${id}-picker`}
            aria-label={`Insert data into ${label}`}
            onClick={() => setOpen(!open)}
            className="flex items-center gap-1 text-xs text-accent hover:underline"
          >
            <Icon name="plus" size={12} /> Insert data
          </button>
          {open && (
            <div
              id={`${id}-picker`}
              role="region"
              aria-label={`Data for ${label}`}
              className="rounded border border-border bg-surface p-3"
            >
              <FieldList fields={fields} onSelect={insert} />
            </div>
          )}
          {preview.mapped && (
            <div
              id={`${id}-preview`}
              className="rounded border border-border bg-surface-strong px-2 py-2 text-xs leading-5"
            >
              {preview.missing.length ? (
                <p role="status" className="break-words text-secondary">
                  Sample unavailable for{" "}
                  {preview.missing.map((path) => `{${path}}`).join(", ")}. Test
                  the source step again or choose another field.
                </p>
              ) : (
                <p className="max-h-24 overflow-auto whitespace-pre-wrap break-words text-secondary">
                  <span className="font-medium">Preview: </span>
                  {preview.text || "(empty text)"}
                </p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
