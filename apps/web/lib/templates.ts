export type StarterTemplate = {
  id: string;
  name: string;
  description: string;
  accent: string;
  trigger: string;
  triggerMetadata?: Record<string, string>;
  actions: Array<{ id: string; metadata: Record<string, string> }>;
};

export function builderMetadata(metadata: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(metadata).map(([key, value]) => [
      key,
      value !== null && typeof value === "object"
        ? JSON.stringify(value)
        : String(value ?? ""),
    ]),
  );
}

export const starterTemplates: StarterTemplate[] = [
  {
    id: "lead-email",
    name: "New lead notification",
    description: "Receive an email whenever a webhook receives a new lead.",
    accent: "from-[#fcecf0] to-[#f4d3dc]",
    trigger: "webhook",
    actions: [
      {
        id: "email",
        metadata: {
          email: "team@example.com",
          subject: "New lead received",
          body: "A new lead was received: {email}",
        },
      },
    ],
  },
  {
    id: "scheduled-health",
    name: "Scheduled health check",
    description: "Call an HTTPS health endpoint on a recurring schedule.",
    accent: "from-[#e0f7f4] to-[#c5eee9]",
    trigger: "schedule",
    triggerMetadata: { intervalSeconds: "3600" },
    actions: [
      {
        id: "http",
        metadata: { method: "GET", url: "https://example.com/health" },
      },
    ],
  },
  {
    id: "polling-alert",
    name: "Polling change alert",
    description: "Watch an API for changes and send the result by email.",
    accent: "from-[#e9efff] to-[#d9e3ff]",
    trigger: "polling",
    triggerMetadata: {
      intervalSeconds: "300",
      method: "GET",
      url: "https://example.com/feed",
    },
    actions: [
      {
        id: "email",
        metadata: {
          email: "team@example.com",
          subject: "API changed",
          body: "Latest response: {poll.body}",
        },
      },
    ],
  },
];
