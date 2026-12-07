export const openApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "FlowForge API",
    version: "1.0.0",
    description:
      "Authentication, connector catalog, and workflow lifecycle API.",
  },
  servers: [{ url: "/api/v1" }],
  tags: [
    { name: "Authentication" },
    { name: "Workflows" },
    { name: "Runs" },
    { name: "Connectors" },
    { name: "Connections" },
  ],
  components: {
    securitySchemes: {
      cookieAuth: { type: "apiKey", in: "cookie", name: "flowforge_access" },
    },
    schemas: {
      Error: {
        type: "object",
        required: ["error", "requestId"],
        properties: {
          error: {
            type: "object",
            required: ["code", "message"],
            properties: {
              code: { type: "string" },
              message: { type: "string" },
              details: {},
            },
          },
          requestId: { type: "string" },
        },
      },
      WorkflowActionInput: {
        type: "object",
        required: ["availableActionId", "actionMetadata"],
        properties: {
          availableActionId: { type: "string" },
          actionMetadata: { type: "object", additionalProperties: true },
        },
      },
      WorkflowInput: {
        type: "object",
        required: ["availableTriggerId", "actions"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 120 },
          description: { type: ["string", "null"], maxLength: 1000 },
          availableTriggerId: { type: "string" },
          triggerMetadata: { type: "object", additionalProperties: true },
          actions: {
            type: "array",
            minItems: 1,
            maxItems: 25,
            items: { $ref: "#/components/schemas/WorkflowActionInput" },
          },
        },
      },
    },
  },
  paths: {
    "/user/signup": {
      post: { tags: ["Authentication"], summary: "Create an account" },
    },
    "/user/signin": {
      post: { tags: ["Authentication"], summary: "Create a session" },
    },
    "/user/refresh": {
      post: { tags: ["Authentication"], summary: "Rotate a session" },
    },
    "/user/logout": {
      post: { tags: ["Authentication"], summary: "Revoke a session" },
    },
    "/zap": {
      get: {
        tags: ["Workflows"],
        summary: "List workflows",
        security: [{ cookieAuth: [] }],
      },
      post: {
        tags: ["Workflows"],
        summary: "Create a draft workflow",
        security: [{ cookieAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/WorkflowInput" },
            },
          },
        },
      },
    },
    "/zap/{zapId}": {
      get: {
        tags: ["Workflows"],
        summary: "Get a workflow",
        security: [{ cookieAuth: [] }],
      },
      patch: {
        tags: ["Workflows"],
        summary: "Edit a workflow draft",
        security: [{ cookieAuth: [] }],
      },
      delete: {
        tags: ["Workflows"],
        summary: "Delete a workflow",
        security: [{ cookieAuth: [] }],
      },
    },
    "/zap/{zapId}/template": {
      post: {
        tags: ["Workflows"],
        summary: "Save a private custom template from a workflow",
        security: [{ cookieAuth: [] }],
      },
    },
    "/templates": {
      get: {
        tags: ["Workflows"],
        summary: "List your custom templates",
        security: [{ cookieAuth: [] }],
      },
    },
    "/templates/{templateId}": {
      get: {
        tags: ["Workflows"],
        summary: "Read your custom template",
        security: [{ cookieAuth: [] }],
      },
      patch: {
        tags: ["Workflows"],
        summary: "Edit your template name and description",
        security: [{ cookieAuth: [] }],
      },
      delete: {
        tags: ["Workflows"],
        summary: "Delete your custom template",
        security: [{ cookieAuth: [] }],
      },
    },
    "/templates/{templateId}/use": {
      post: {
        tags: ["Workflows"],
        summary: "Create a new draft from your custom template",
        security: [{ cookieAuth: [] }],
      },
    },
    "/zap/{zapId}/publish": {
      post: {
        tags: ["Workflows"],
        summary: "Publish an immutable version",
        security: [{ cookieAuth: [] }],
      },
    },
    "/zap/{zapId}/pause": {
      post: {
        tags: ["Workflows"],
        summary: "Pause a workflow",
        security: [{ cookieAuth: [] }],
      },
    },
    "/zap/{zapId}/resume": {
      post: {
        tags: ["Workflows"],
        summary: "Resume a workflow",
        security: [{ cookieAuth: [] }],
      },
    },
    "/zap/{zapId}/archive": {
      post: {
        tags: ["Workflows"],
        summary: "Archive a workflow",
        security: [{ cookieAuth: [] }],
      },
    },
    "/zap/{zapId}/duplicate": {
      post: {
        tags: ["Workflows"],
        summary: "Duplicate as a draft",
        security: [{ cookieAuth: [] }],
      },
    },
    "/zap/{zapId}/versions": {
      get: {
        tags: ["Workflows"],
        summary: "List immutable versions",
        security: [{ cookieAuth: [] }],
      },
    },
    "/zap/runs": {
      get: {
        tags: ["Runs"],
        summary: "List runs across the signed-in user's workflows",
        security: [{ cookieAuth: [] }],
      },
    },
    "/zap/runs/metrics": {
      get: {
        tags: ["Runs"],
        summary:
          "Get filtered execution success, latency, retry, and failure metrics",
        security: [{ cookieAuth: [] }],
      },
    },
    "/zap/notifications": {
      get: {
        tags: ["Runs"],
        summary: "List persistent workflow failure notifications",
        security: [{ cookieAuth: [] }],
      },
    },
    "/zap/notifications/read-all": {
      post: {
        tags: ["Runs"],
        summary: "Mark all workflow failure notifications as read",
        security: [{ cookieAuth: [] }],
      },
    },
    "/zap/{zapId}/runs": {
      get: {
        tags: ["Runs"],
        summary: "List durable workflow runs and step attempts",
        security: [{ cookieAuth: [] }],
      },
    },
    "/zap/{zapId}/runs/{runId}": {
      get: {
        tags: ["Runs"],
        summary: "Get a durable run with step and attempt details",
        security: [{ cookieAuth: [] }],
      },
    },
    "/zap/{zapId}/runs/{runId}/replay": {
      post: {
        tags: ["Runs"],
        summary:
          "Replay a failed or dead-letter run from its immutable snapshot",
        security: [{ cookieAuth: [] }],
      },
    },
    "/trigger/available": {
      get: {
        tags: ["Connectors"],
        summary: "List trigger connectors",
        security: [{ cookieAuth: [] }],
      },
    },
    "/action/available": {
      get: {
        tags: ["Connectors"],
        summary: "List action connectors",
        security: [{ cookieAuth: [] }],
      },
    },
    "/action/registry": {
      get: {
        tags: ["Connectors"],
        summary: "List versioned connector contracts and builder fields",
        security: [{ cookieAuth: [] }],
      },
    },
    "/connections": {
      get: {
        tags: ["Connections"],
        summary:
          "List the signed-in user's reusable connections without secrets",
        security: [{ cookieAuth: [] }],
      },
      post: {
        tags: ["Connections"],
        summary: "Create an encrypted manual connection",
        security: [{ cookieAuth: [] }],
      },
    },
    "/connections/catalog": {
      get: {
        tags: ["Connections"],
        summary: "List connector connection and OAuth capabilities",
        security: [{ cookieAuth: [] }],
      },
    },
    "/connections/{connectionId}/test": {
      post: {
        tags: ["Connections"],
        summary: "Test and update a reusable connection",
        security: [{ cookieAuth: [] }],
      },
    },
    "/connections/{connectionId}": {
      delete: {
        tags: ["Connections"],
        summary: "Remove a reusable connection",
        security: [{ cookieAuth: [] }],
      },
    },
    "/connections/oauth/{provider}/start": {
      post: {
        tags: ["Connections"],
        summary: "Create a provider OAuth authorization URL",
        security: [{ cookieAuth: [] }],
      },
    },
    "/connections/oauth/{provider}/callback": {
      get: {
        tags: ["Connections"],
        summary: "Complete a Slack or Google OAuth callback",
      },
    },
  },
} as const;
