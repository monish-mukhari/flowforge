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
    id: "webhook-receipt",
    name: "Return a webhook receipt",
    description: "Return a JSON receipt with the incoming request ID.",
    accent: "from-[#fcecf0] to-[#f4d3dc]",
    trigger: "webhook",
    actions: [
      {
        id: "flow-control",
        metadata: {
          event: "respond",
          payload: '{"accepted":true,"reference":"{id}"}',
        },
      },
    ],
  },
  {
    id: "plain-html",
    name: "Clean HTML for storage",
    description:
      "Extract readable text from incoming HTML and save it for one day.",
    accent: "from-[#e1f5ee] to-[#cbefdf]",
    trigger: "webhook",
    actions: [
      { id: "documents", metadata: { event: "html", text: "{html}" } },
      {
        id: "data-store",
        metadata: {
          event: "set",
          namespace: "articles",
          key: "{id}",
          ttlMinutes: "1440",
          value: "{last.text}",
        },
      },
    ],
  },
  {
    id: "route-ticket",
    name: "Classify a support ticket",
    description:
      "Use Jona to extract category and priority, then store the structured result.",
    accent: "from-[#f7eefc] to-[#e7dcfa]",
    trigger: "webhook",
    actions: [
      {
        id: "ai",
        metadata: {
          tier: "standard",
          instructions: "Classify the support ticket by category and urgency.",
          input: "{message}",
          responseFields: "category,priority",
        },
      },
      {
        id: "data-store",
        metadata: {
          event: "set",
          namespace: "triage",
          key: "{id}",
          value: "{last.data}",
        },
      },
    ],
  },
  {
    id: "pdf-archive",
    name: "Archive PDF text",
    description:
      "Extract embedded text from a small base64 PDF and save the result by ID.",
    accent: "from-[#ecf0fc] to-[#d3dcf4]",
    trigger: "webhook",
    actions: [
      { id: "documents", metadata: { event: "pdf_text", text: "{base64}" } },
      {
        id: "data-store",
        metadata: {
          event: "set",
          namespace: "documents",
          key: "{id}",
          value: "{last.text}",
        },
      },
    ],
  },
  {
    id: "review-mail",
    name: "Approve outgoing email",
    description:
      "Ask a workflow administrator to review an incoming request before sending an email.",
    accent: "from-[#fcecf0] to-[#f4d3dc]",
    trigger: "webhook",
    actions: [
      {
        id: "flow-control",
        metadata: {
          event: "approval",
          message: "Review the request from {name}.",
        },
      },
      {
        id: "email",
        metadata: {
          email: "team@example.com",
          subject: "Approved request",
          body: "Request approved for {name}.",
        },
      },
    ],
  },
  {
    id: "order-counter",
    name: "Count incoming order items",
    description:
      "Loop over a webhook items array and track quantities by SKU in Data Store.",
    accent: "from-[#e0f7f4] to-[#c5eee9]",
    trigger: "webhook",
    actions: [
      { id: "flow-control", metadata: { event: "each", items: "{items}" } },
      {
        id: "data-store",
        metadata: {
          event: "increment",
          namespace: "orders",
          key: "{item.sku}",
          amount: "{item.quantity}",
        },
      },
      { id: "flow-control", metadata: { event: "end" } },
    ],
  },
  {
    id: "priority-queue",
    name: "Route urgent requests",
    description:
      "Count urgent and regular requests in separate workflow counters.",
    accent: "from-[#e9efff] to-[#d9e3ff]",
    trigger: "webhook",
    actions: [
      {
        id: "flow-control",
        metadata: {
          event: "if",
          input: "{priority}",
          operator: "equals",
          target: "urgent",
        },
      },
      {
        id: "data-store",
        metadata: {
          event: "increment",
          namespace: "requests",
          key: "urgent",
          amount: "1",
        },
      },
      { id: "flow-control", metadata: { event: "else" } },
      {
        id: "data-store",
        metadata: {
          event: "increment",
          namespace: "requests",
          key: "regular",
          amount: "1",
        },
      },
      { id: "flow-control", metadata: { event: "end" } },
    ],
  },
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
