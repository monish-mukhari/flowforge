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
    "/workflow-generations/agent": {
      get: {
        tags: ["Workflows"],
        summary: "Check availability of the FlowForge-managed agent",
        security: [{ cookieAuth: [] }],
      },
    },
    "/workflow-generations/conversation": {
      get: {
        tags: ["Workflows"],
        summary: "Get your most recently updated chat identifier",
        security: [{ cookieAuth: [] }],
      },
    },
    "/workflow-generations/conversations": {
      get: {
        tags: ["Workflows"],
        summary: "List your saved chats, newest first",
        security: [{ cookieAuth: [] }],
        parameters: [
          {
            in: "query",
            name: "cursor",
            schema: { type: "string", format: "uuid" },
          },
          {
            in: "query",
            name: "limit",
            schema: { type: "integer", minimum: 1, maximum: 50, default: 10 },
          },
        ],
      },
      post: {
        tags: ["Workflows"],
        summary:
          "Start a new chat while retaining previous conversations and workflows",
        security: [{ cookieAuth: [] }],
      },
    },
    "/workflow-generations/conversations/{conversationId}": {
      delete: {
        tags: ["Workflows"],
        summary: "Delete your chat history while retaining saved workflows",
        security: [{ cookieAuth: [] }],
        parameters: [
          {
            in: "path",
            name: "conversationId",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "204": { description: "Chat deleted" },
          "404": { description: "Chat not found" },
          "409": { description: "Wait for the pending response" },
        },
      },
      get: {
        tags: ["Workflows"],
        summary: "Retrieve one of your saved chats and its workflow status",
        security: [{ cookieAuth: [] }],
        parameters: [
          {
            in: "path",
            name: "conversationId",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
      },
    },
    "/workflow-generations/{generationId}/discard": {
      post: {
        tags: ["Workflows"],
        summary:
          "Discard an unapplied chat reply without changing the workflow",
        security: [{ cookieAuth: [] }],
        parameters: [
          {
            in: "path",
            name: "generationId",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
      },
    },
    "/workflow-generations/options": {
      get: {
        tags: ["Workflows"],
        summary:
          "List available managed/BYOK workflow-generation accounts, credits, and rate limit",
        security: [{ cookieAuth: [] }],
      },
    },
    "/workflow-generations": {
      post: {
        tags: ["Workflows"],
        summary: "Generate a supported workflow proposal from a description",
        description:
          "Requires a UUID requestId for idempotency. Costs 3 Jona credits for a usable proposal; failures, clarification, and unsupported requests are refunded. Limited to 5 attempts per hour per user. Does not create or run a workflow.",
        security: [{ cookieAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                additionalProperties: false,
                required: ["requestId", "prompt"],
                properties: {
                  requestId: { type: "string", format: "uuid" },
                  prompt: { type: "string", minLength: 1, maxLength: 4000 },
                  provider: { type: "string", enum: ["gemini", "openai"] },
                  connectionId: { type: "string", format: "uuid" },
                  conversationId: { type: "string", format: "uuid" },
                },
              },
            },
          },
        },
      },
    },
    "/workflow-generations/{generationId}": {
      get: {
        tags: ["Workflows"],
        summary: "Retrieve an owned workflow proposal or its generation status",
        security: [{ cookieAuth: [] }],
        parameters: [
          {
            in: "path",
            name: "generationId",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
      },
    },
    "/workflow-generations/{generationId}/draft": {
      post: {
        tags: ["Workflows"],
        summary:
          "Idempotently create or revise an unpublished private workflow from an owned proposal",
        description:
          "A proposal can be applied within 24 hours. Conversation revisions update the same draft; published/shared workflows and stale concurrent edits are rejected. No further credits are charged. Accounts must be configured and steps tested before publishing.",
        security: [{ cookieAuth: [] }],
        parameters: [
          {
            in: "path",
            name: "generationId",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
      },
    },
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
