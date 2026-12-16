import { Icon, type IconName } from "../../../components/Icon";
export type NodeCommand =
  | "edit"
  | "test"
  | "toggle"
  | "copy"
  | "duplicate"
  | "delete";
export function NodeToolbar({
  index,
  disabled,
  inactive,
  hasApp,
  flow,
  canDuplicate,
  command,
}: {
  index: number;
  disabled: boolean;
  inactive: boolean;
  hasApp: boolean;
  flow: boolean;
  canDuplicate: boolean;
  command: (command: NodeCommand) => void;
}) {
  const tools: {
    command: NodeCommand;
    label: string;
    icon: IconName;
    unavailable?: boolean;
  }[] = [
    { command: "edit", label: "Configure", icon: "settings" },
    { command: "test", label: "Test", icon: "play", unavailable: !hasApp },
    ...(index < 0
      ? []
      : [
          {
            command: "toggle" as const,
            label: inactive ? "Enable" : "Disable",
            icon: "power" as const,
            unavailable: flow,
          },
          {
            command: "copy" as const,
            label: "Copy",
            icon: "copy" as const,
            unavailable: !hasApp,
          },
          {
            command: "duplicate" as const,
            label: "Duplicate",
            icon: "layers" as const,
            unavailable: !canDuplicate,
          },
          {
            command: "delete" as const,
            label: "Delete",
            icon: "trash" as const,
          },
        ]),
  ];
  return (
    <div
      role="toolbar"
      aria-label={
        index < 0 ? "Trigger options" : "Action " + (index + 1) + " options"
      }
      className="flex items-center gap-0.5 rounded border border-border bg-surface p-1 shadow-sm"
    >
      {tools.map((tool) => (
        <button
          key={tool.command}
          type="button"
          title={tool.label}
          aria-label={
            tool.label + (index < 0 ? " trigger" : " action " + (index + 1))
          }
          disabled={disabled || tool.unavailable}
          onClick={() => command(tool.command)}
          className="flex h-7 w-7 items-center justify-center rounded text-secondary hover:bg-surface-strong hover:text-foreground focus-visible:text-foreground disabled:opacity-35"
        >
          <Icon name={tool.icon} size={15} />
        </button>
      ))}
    </div>
  );
}
