import { AppIcon } from "./AppIcon";

const labels: Record<string, string> = {
  email: "Gmail",
  "google-sheets": "Google Sheets",
  slack: "Slack",
  solana: "Solana",
  webhook: "Webhook",
  http: "HTTP Request",
  schedule: "Schedule",
  polling: "Polling",
};

/** Equal-sized app cells share one outline and dividers; artwork stays unobscured. */
export function AppIconStrip({
  apps,
  limit = 4,
}: {
  apps: Array<{ id: string; name?: string }>;
  limit?: number;
}) {
  if (apps.length === 0) return null;
  return (
    <div className="app-icon-strip">
      {apps.slice(0, limit).map((app, index) => (
        <span
          key={`${app.id}-${index}`}
          title={labels[app.id] || app.name || app.id}
        >
          <AppIcon
            app={{ id: app.id, name: labels[app.id] || app.name || app.id }}
            size="sm"
          />
        </span>
      ))}
      {apps.length > limit && (
        <span className="text-xs text-secondary">+{apps.length - limit}</span>
      )}
    </div>
  );
}
