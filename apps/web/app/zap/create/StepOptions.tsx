import type { DraftAction } from "./draft";
import type { StepEditor } from "../../../lib/types";

export function StepOptions({
  action,
  patch,
  output,
  pinned,
  pin,
  copy,
}: {
  action: DraftAction;
  patch: (editor: StepEditor) => void;
  output?: unknown;
  pinned: boolean;
  pin: (output: unknown) => void;
  copy: () => void;
}) {
  const editor = action.editor ?? {};
  return (
    <details className="shrink-0 border-b border-border px-6 py-3 text-sm">
      <summary className="cursor-pointer font-medium">
        Step options{pinned ? " (output pinned)" : ""}
        {editor.disabled ? " (disabled)" : ""}
      </summary>
      <div className="mt-3 space-y-3">
        <label className="block">
          Step name
          <input
            className="input w-full"
            maxLength={80}
            value={editor.label ?? ""}
            onChange={(e) => patch({ ...editor, label: e.target.value })}
          />
        </label>
        <label className="block">
          Notes
          <textarea
            className="input w-full"
            maxLength={1000}
            value={editor.note ?? ""}
            onChange={(e) => patch({ ...editor, note: e.target.value })}
          />
        </label>
        {action.app?.id !== "flow-control" && (
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              checked={!!editor.disabled}
              onChange={(e) => patch({ ...editor, disabled: e.target.checked })}
            />{" "}
            Disable in published runs
          </label>
        )}
        <button
          className="button button-secondary"
          disabled={!pinned && output === undefined}
          onClick={() => pin(pinned ? undefined : output)}
        >
          {pinned ? "Unpin test output" : "Pin test output"}
        </button>
        <p className="text-xs text-secondary">
          Pinned output is used only for downstream tests in this tab. Copy
          includes configured values. Connections must be selected again.
        </p>
        <button className="button button-secondary" onClick={copy}>
          Copy action
        </button>
      </div>
    </details>
  );
}
