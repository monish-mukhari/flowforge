import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import request from "supertest";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
const provider = vi.hoisted(() => ({ generate: vi.fn() }));
vi.mock("@repo/ai/workflow-builder-client", () => ({
  generateWorkflowProposal: provider.generate,
}));
import prisma from "@repo/db/client";
import { ensureJonaAccount, reserveJonaCredits } from "@repo/db/jona-credits";
import { expireWorkflowGenerations } from "@repo/db/workflow-generations";
import { encryptConnectionCredentials } from "@repo/db/connection-crypto";
import { app } from "../src/index";
import { config } from "../src/config";
const enabled = process.env.WORKFLOW_BUILDER_DB_TESTS === "true";
const proposal = () => ({
  name: "Lead notification",
  description: "Send a notification for an incoming lead",
  trigger: {
    id: "webhook",
    event: "catch_hook",
    purpose: "Receive a lead",
    fields: [],
  },
  actions: [
    {
      id: "email",
      event: null,
      purpose: "Notify the team",
      fields: [
        { key: "email", value: "sales@example.invalid" },
        { key: "body", value: "New enquiry from {email}" },
      ],
    },
  ],
  assumptions: ["The payload contains email."],
  questions: [],
  unsupported: [],
});
let userId: number, otherUserId: number, token: string, otherToken: string;
const body = (requestId = randomUUID()) => ({
  requestId,
  prompt: "When a webhook receives a lead, email our sales team",
  provider: "gemini",
});
const generate = (
  input: ReturnType<typeof body> & { conversationId?: string } = body(),
) =>
  request(app)
    .post("/api/v1/workflow-generations")
    .set("Authorization", `Bearer ${token}`)
    .send(input);
async function account() {
  return prisma.jonaCreditAccount.findUniqueOrThrow({ where: { userId } });
}
async function identity() {
  const user = await prisma.user.create({
    data: {
      name: "Workflow builder integration",
      email: `builder-${randomUUID()}@example.invalid`,
      passwordHash: "integration-only-not-a-password",
    },
  });
  const session = await prisma.authSession.create({
    data: {
      userId: user.id,
      refreshTokenHash: randomUUID(),
      expiresAt: new Date(Date.now() + 3600_000),
    },
  });
  return {
    id: user.id,
    token: jwt.sign(
      { sub: String(user.id), sid: session.id, type: "access" },
      config.JWT_PASSWORD,
      {
        algorithm: "HS256",
        issuer: "flowforge",
        audience: "flowforge-api",
        expiresIn: "1h",
      },
    ),
  };
}
describe.skipIf(!enabled)(
  "workflow builder against PostgreSQL",
  { timeout: 20000 },
  () => {
    async function chat() {
      const response = await request(app)
        .post("/api/v1/workflow-generations/conversations")
        .set("Authorization", `Bearer ${token}`)
        .send({});
      expect(response.status).toBe(201);
      return response.body.conversation.id as string;
    }
    const save = (id: string) =>
      request(app)
        .post(`/api/v1/workflow-generations/${id}/draft`)
        .set("Authorization", `Bearer ${token}`)
        .send({});
    beforeEach(async () => {
      vi.clearAllMocks();
      vi.stubEnv("GEMINI_API_KEY", "provider-test-key");
      vi.stubEnv("JONA_MANAGED_PROVIDERS", "gemini");
      vi.stubEnv("JONA_MANAGED_TIERS", "standard");
      const owner = await identity(),
        other = await identity();
      userId = owner.id;
      token = owner.token;
      otherUserId = other.id;
      otherToken = other.token;
      provider.generate.mockResolvedValue(proposal());
    });
    afterEach(async () => {
      await prisma.user.deleteMany({
        where: { id: { in: [userId, otherUserId].filter(Boolean) } },
      });
      vi.unstubAllEnvs();
    });
    afterAll(async () => {
      await prisma.$disconnect();
    });
    it("uses the FlowForge-managed agent without client model configuration", async () => {
      const conversationId = await chat();
      const response = await request(app)
        .post("/api/v1/workflow-generations")
        .set("Authorization", `Bearer ${token}`)
        .send({
          requestId: randomUUID(),
          prompt: "Send an email when a new lead arrives",
          conversationId,
        });
      expect(response.status).toBe(201);
      expect(provider.generate.mock.calls[0]![0].provider).toBe("gemini");
      const availability = await request(app)
        .get("/api/v1/workflow-generations/agent")
        .set("Authorization", `Bearer ${token}`);
      expect(availability.body).toEqual({ available: true });
    });
    it("retains previous dialogue and its workflow when starting a new chat", async () => {
      const conversationId = await chat();
      const first = await generate({ ...body(), conversationId });
      const saved = await save(first.body.generation.id);
      const next = await chat();
      expect(next).not.toBe(conversationId);
      expect(await prisma.jonaConversation.count({ where: { userId } })).toBe(
        2,
      );
      const retired = await prisma.workflowGeneration.findUniqueOrThrow({
        where: { id: first.body.generation.id },
      });
      expect(retired.message).toBe(body().prompt);
      expect(retired.definition).not.toBeNull();
      expect(retired.conversationId).toBe(conversationId);
      expect(retired.draftId).toBe(saved.body.zapId);
      expect((await account()).balance).toBe(97);
      expect(
        await prisma.zap.count({ where: { userId, status: "DRAFT" } }),
      ).toBe(1);
      const unavailable = await request(app)
        .get(`/api/v1/workflow-generations/conversations/${conversationId}`)
        .set("Authorization", `Bearer ${token}`);
      expect(unavailable.status).toBe(200);
      expect(unavailable.body.conversation.generations).toHaveLength(1);
      const current = await request(app)
        .get("/api/v1/workflow-generations/conversation")
        .set("Authorization", `Bearer ${token}`);
      expect(current.body.conversation.id).toBe(next);
      expect(await prisma.jonaCreditUsage.count({ where: { userId } })).toBe(1);
    });
    it("paginates saved conversations by recency and scopes results and cursors to their owner", async () => {
      const timestamp = new Date();
      const ids: string[] = [];
      for (let index = 0; index < 5; index++) {
        const saved = await prisma.jonaConversation.create({
          data: {
            userId,
            title: `Saved chat ${index}`,
            updatedAt: timestamp,
            generations: {
              create: {
                userId,
                requestId: randomUUID(),
                promptHash: randomUUID(),
                message: `Request ${index}`,
                status: "FAILED",
                expiresAt: new Date(Date.now() + 60000),
              },
            },
          },
        });
        ids.push(saved.id);
      }
      await chat(); // Empty chats are not listed in Recents.
      const get = (url: string, bearer = token) =>
        request(app).get(url).set("Authorization", `Bearer ${bearer}`);
      const first = await get(
        "/api/v1/workflow-generations/conversations?limit=2",
      );
      expect(first.status).toBe(200);
      expect(
        first.body.conversations.map((item: { id: string }) => item.id),
      ).toEqual(ids.sort().reverse().slice(0, 2));
      const second = await get(
        `/api/v1/workflow-generations/conversations?limit=2&cursor=${first.body.nextCursor}`,
      );
      const third = await get(
        `/api/v1/workflow-generations/conversations?limit=2&cursor=${second.body.nextCursor}`,
      );
      expect(
        [
          ...first.body.conversations,
          ...second.body.conversations,
          ...third.body.conversations,
        ].map((item: { id: string }) => item.id),
      ).toEqual(ids);
      expect(third.body.nextCursor).toBeNull();
      expect(
        (await get("/api/v1/workflow-generations/conversations", otherToken))
          .body.conversations,
      ).toEqual([]);
      expect(
        (
          await get(
            `/api/v1/workflow-generations/conversations?cursor=${ids[0]}`,
            otherToken,
          )
        ).status,
      ).toBe(404);
    });
    it("deletes a chat while retaining its workflow, credits, and idempotency record", async () => {
      const conversationId = await chat();
      const input = { ...body(), conversationId };
      const first = await generate(input);
      const saved = await save(first.body.generation.id);
      const deleted = await request(app)
        .delete(`/api/v1/workflow-generations/conversations/${conversationId}`)
        .set("Authorization", `Bearer ${token}`);
      expect(deleted.status).toBe(204);
      expect(
        await prisma.jonaConversation.findUnique({
          where: { id: conversationId },
        }),
      ).toBeNull();
      const retained = await prisma.workflowGeneration.findUniqueOrThrow({
        where: { id: first.body.generation.id },
      });
      expect(retained.conversationId).toBeNull();
      expect(retained.message).toBeNull();
      expect(retained.definition).toBeNull();
      expect(retained.baseWorkflowHash).toBeNull();
      expect(retained.draftId).toBe(saved.body.zapId);
      expect(
        await prisma.zap.count({ where: { id: saved.body.zapId, userId } }),
      ).toBe(1);
      expect((await account()).balance).toBe(97);
      expect(await prisma.jonaCreditUsage.count({ where: { userId } })).toBe(1);
      const history = await request(app)
        .get(`/api/v1/workflow-generations/conversations/${conversationId}`)
        .set("Authorization", `Bearer ${token}`);
      expect(history.status).toBe(404);
      expect((await generate(input)).status).toBe(200);
      expect(provider.generate).toHaveBeenCalledTimes(1);
    });
    it("does not let another account delete a chat", async () => {
      const conversationId = await chat();
      const result = await request(app)
        .delete(`/api/v1/workflow-generations/conversations/${conversationId}`)
        .set("Authorization", `Bearer ${otherToken}`);
      expect(result.status).toBe(404);
      expect(
        await prisma.jonaConversation.count({
          where: { id: conversationId, userId },
        }),
      ).toBe(1);
    });
    it("refuses to delete a chat while a response is pending", async () => {
      const conversationId = await chat();
      await prisma.workflowGeneration.create({
        data: {
          userId,
          conversationId,
          requestId: randomUUID(),
          promptHash: randomUUID(),
          status: "PENDING",
          message: "A pending request",
          expiresAt: new Date(Date.now() + 60000),
        },
      });
      const result = await request(app)
        .delete(`/api/v1/workflow-generations/conversations/${conversationId}`)
        .set("Authorization", `Bearer ${token}`);
      expect(result.status).toBe(409);
      expect(result.body.error.code).toBe("CHAT_TURN_PENDING");
      expect(
        await prisma.jonaConversation.count({ where: { id: conversationId } }),
      ).toBe(1);
      expect(
        await prisma.workflowGeneration.count({
          where: { conversationId, status: "PENDING" },
        }),
      ).toBe(1);
    });
    it("serializes deleting a chat with saving its draft", async () => {
      const conversationId = await chat();
      const generated = await generate({ ...body(), conversationId });
      const [saved, deleted] = await Promise.all([
        save(generated.body.generation.id),
        request(app)
          .delete(
            `/api/v1/workflow-generations/conversations/${conversationId}`,
          )
          .set("Authorization", `Bearer ${token}`),
      ]);
      expect([201, 409]).toContain(saved.status);
      expect(deleted.status).toBe(204);
      expect(
        await prisma.jonaConversation.count({ where: { id: conversationId } }),
      ).toBe(0);
      expect(await prisma.zap.count({ where: { userId } })).toBe(
        saved.status === 201 ? 1 : 0,
      );
    });
    it("persists conversation context and revises the same unpublished workflow without duplicating drafts or charges", async () => {
      const conversationId = await chat();
      const first = await generate({ ...body(), conversationId });
      const saved = await save(first.body.generation.id);
      expect(saved.status).toBe(201);
      const zapId = saved.body.zapId;
      const action = await prisma.action.findFirstOrThrow({ where: { zapId } });
      await prisma.action.update({
        where: { id: action.id },
        data: {
          metadata: {
            ...(action.metadata as object),
            connectionId: "private-account-selection",
          },
        },
      });
      provider.generate.mockResolvedValueOnce({
        ...proposal(),
        name: "Updated lead notification",
        description: "Updated the message for the sales team.",
        actions: [
          {
            ...proposal().actions[0],
            fields: [{ key: "body", value: "Updated lead: {email}" }],
          },
        ],
      });
      const second = await generate({
        ...body(),
        conversationId,
        prompt: "Change the email message to Updated lead",
      });
      expect(second.status).toBe(201);
      expect(provider.generate.mock.calls[1]![0].context).toContain(
        "currentWorkflow",
      );
      expect(provider.generate.mock.calls[1]![0].context).toContain(
        "When a webhook receives a lead",
      );
      expect(provider.generate.mock.calls[1]![0].context).not.toContain(
        "private-account-selection",
      );
      const updates = await Promise.all([
        save(second.body.generation.id),
        save(second.body.generation.id),
      ]);
      expect(updates.map((item) => item.body.zapId)).toEqual([zapId, zapId]);
      const workflow = await prisma.zap.findUniqueOrThrow({
        where: { id: zapId },
        include: { actions: true, versions: true },
      });
      expect(workflow.status).toBe("DRAFT");
      expect(workflow.publishedVersion).toBeNull();
      expect(workflow.versions).toHaveLength(0);
      expect(workflow.name).toBe("Updated lead notification");
      expect(workflow.actions[0]!.metadata).toMatchObject({
        body: "Updated lead: {email}",
        connectionId: "private-account-selection",
      });
      expect(await prisma.zap.count({ where: { userId } })).toBe(1);
      expect((await account()).balance).toBe(94);
      const history = await request(app)
        .get(`/api/v1/workflow-generations/conversations/${conversationId}`)
        .set("Authorization", `Bearer ${token}`);
      expect(history.body.conversation.generations).toHaveLength(2);
      expect(history.body.conversation.draft.id).toBe(zapId);
      expect(
        history.body.conversation.generations.every(
          (item: { status: string }) => item.status === "CREATED",
        ),
      ).toBe(true);
    });
    it("keeps clarification history and accepts a short conversational answer without charging for clarification", async () => {
      const conversationId = await chat();
      provider.generate.mockResolvedValueOnce({
        ...proposal(),
        trigger: null,
        actions: [],
        questions: ["Which app should start the workflow?"],
      });
      expect((await generate({ ...body(), conversationId })).status).toBe(201);
      expect((await account()).balance).toBe(100);
      const followup = await generate({
        ...body(),
        conversationId,
        prompt: "Webhook",
      });
      expect(followup.status).toBe(201);
      expect(provider.generate.mock.calls[1]![0].context).toContain(
        "Which app should start",
      );
      expect((await save(followup.body.generation.id)).status).toBe(201);
      expect((await account()).balance).toBe(97);
    });
    it("isolates conversation history and rejects another user's chat before calling the model", async () => {
      const conversationId = await chat();
      const foreign = await request(app)
        .get(`/api/v1/workflow-generations/conversations/${conversationId}`)
        .set("Authorization", `Bearer ${otherToken}`);
      expect(foreign.status).toBe(404);
      const response = await request(app)
        .post("/api/v1/workflow-generations")
        .set("Authorization", `Bearer ${otherToken}`)
        .send({ ...body(), conversationId });
      expect(response.status).toBe(404);
      expect(provider.generate).not.toHaveBeenCalled();
      const list = await request(app)
        .get("/api/v1/workflow-generations/conversation")
        .set("Authorization", `Bearer ${otherToken}`);
      expect(list.body.conversation).toBeNull();
    });
    it("serializes chat turns while allowing a duplicate request to retrieve the pending response", async () => {
      const conversationId = await chat();
      const input = { ...body(), conversationId };
      let release!: () => void;
      let started!: () => void;
      const waiting = new Promise<void>((resolve) => {
        release = resolve;
      });
      const entered = new Promise<void>((resolve) => {
        started = resolve;
      });
      provider.generate.mockImplementationOnce(async () => {
        started();
        await waiting;
        return proposal();
      });
      const first = generate(input).then((result) => result);
      await entered;
      const reset = await request(app)
        .post("/api/v1/workflow-generations/conversations")
        .set("Authorization", `Bearer ${token}`)
        .send({});
      expect(reset.status).toBe(409);
      expect((await generate(input)).status).toBe(202);
      expect(
        (
          await generate({
            ...body(),
            conversationId,
            prompt: "Add a new notification step",
          })
        ).status,
      ).toBe(409);
      release();
      expect((await first).status).toBe(201);
      expect(provider.generate).toHaveBeenCalledTimes(1);
      expect((await account()).balance).toBe(97);
    });
    it("rejects stale edits, supports discarding the reply, and preserves manual changes", async () => {
      const conversationId = await chat();
      const first = await generate({ ...body(), conversationId });
      const zapId = (await save(first.body.generation.id)).body.zapId;
      const next = await generate({
        ...body(),
        conversationId,
        prompt: "Rewrite the notification message",
      });
      await prisma.zap.update({
        where: { id: zapId },
        data: { name: "Manually edited" },
      });
      const stale = await save(next.body.generation.id);
      expect(stale.status).toBe(409);
      expect(stale.body.error.code).toBe("CHAT_WORKFLOW_CHANGED");
      expect(
        (await prisma.zap.findUniqueOrThrow({ where: { id: zapId } })).name,
      ).toBe("Manually edited");
      expect(
        (
          await request(app)
            .post(
              `/api/v1/workflow-generations/${next.body.generation.id}/discard`,
            )
            .set("Authorization", `Bearer ${token}`)
            .send({})
        ).status,
      ).toBe(200);
      expect(
        (
          await generate({
            ...body(),
            conversationId,
            prompt: "Keep the manual name and shorten the message",
          })
        ).status,
      ).toBe(201);
    });
    it("never edits a published workflow, including publication while the AI response is in flight", async () => {
      const conversationId = await chat();
      const first = await generate({ ...body(), conversationId });
      const zapId = (await save(first.body.generation.id)).body.zapId;
      const next = await generate({
        ...body(),
        conversationId,
        prompt: "Shorten the notification message",
      });
      await prisma.zap.update({
        where: { id: zapId },
        data: { status: "PUBLISHED", publishedVersion: 1 },
      });
      const denied = await save(next.body.generation.id);
      expect(denied.status).toBe(409);
      expect(denied.body.error.code).toBe("CHAT_DRAFT_PUBLISHED");
      await request(app)
        .post(`/api/v1/workflow-generations/${next.body.generation.id}/discard`)
        .set("Authorization", `Bearer ${token}`)
        .send({});
      const before = (await account()).balance;
      expect(
        (
          await generate({
            ...body(),
            conversationId,
            prompt: "Try another change to the workflow",
          })
        ).status,
      ).toBe(409);
      expect((await account()).balance).toBe(before);
      expect(provider.generate).toHaveBeenCalledTimes(2);
    });
    it("generates a reviewable plan, charges once, and creates only one inactive draft across retries", async () => {
      const input = body();
      const first = await generate(input);
      expect(first.status).toBe(201);
      const id = first.body.generation.id;
      expect(first.body.generation.plan.canCreate).toBe(true);
      expect(await prisma.zap.count({ where: { userId } })).toBe(0);
      expect((await account()).balance).toBe(97);
      expect((await generate(input)).status).toBe(200);
      expect(provider.generate).toHaveBeenCalledTimes(1);
      const saves = await Promise.all(
        Array.from({ length: 4 }, () =>
          request(app)
            .post(`/api/v1/workflow-generations/${id}/draft`)
            .set("Authorization", `Bearer ${token}`)
            .send({}),
        ),
      );
      expect(saves.map((result) => result.status)).toEqual([
        201, 201, 201, 201,
      ]);
      expect(new Set(saves.map((result) => result.body.zapId)).size).toBe(1);
      const draft = await prisma.zap.findFirstOrThrow({
        where: { userId },
        include: { trigger: true, actions: true },
      });
      expect(draft.status).toBe("DRAFT");
      expect(draft.publishedVersion).toBeNull();
      expect(draft.trigger!.triggerId).toBe("webhook");
      expect(draft.actions[0]!.sortingOrder).toBe(0);
      expect((await account()).balance).toBe(97);
    });
    it("returns a pending generation for concurrent duplicate requests without a second provider call", async () => {
      let release!: (value: ReturnType<typeof proposal>) => void;
      provider.generate.mockImplementation(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      );
      const input = body();
      const first = generate(input).then((response) => response);
      await vi.waitFor(() =>
        expect(provider.generate).toHaveBeenCalledTimes(1),
      );
      const duplicate = await generate(input);
      expect(duplicate.status).toBe(202);
      release(proposal());
      expect((await first).status).toBe(201);
      expect((await account()).balance).toBe(97);
      expect(await prisma.jonaCreditUsage.count({ where: { userId } })).toBe(1);
    });
    it("rejects changing a description under an already-used idempotency key", async () => {
      const input = body();
      await generate(input);
      const changed = await generate({
        ...input,
        prompt: "A completely different scheduled workflow",
      });
      expect(changed.status).toBe(409);
      expect(provider.generate).toHaveBeenCalledTimes(1);
    });
    it("corrects invalid mappings within one credit reservation", async () => {
      const invalid = proposal();
      invalid.actions[0]!.fields[1]!.value = "{steps.0.email}";
      provider.generate
        .mockResolvedValueOnce(invalid)
        .mockResolvedValueOnce(proposal());
      const result = await generate();
      expect(result.status).toBe(201);
      expect(result.body.generation.plan.canCreate).toBe(true);
      expect(provider.generate).toHaveBeenCalledTimes(2);
      expect((await account()).balance).toBe(97);
      expect(await prisma.jonaCreditUsage.count({ where: { userId } })).toBe(1);
    });
    it("refunds failed and unsafe generations and does not create workflows", async () => {
      provider.generate.mockRejectedValueOnce(
        new Error("provider failure with private details"),
      );
      const failed = await generate();
      expect(failed.status).toBe(502);
      expect(JSON.stringify(failed.body)).not.toContain("private details");
      expect((await account()).balance).toBe(100);
      const unsafe = proposal();
      unsafe.actions[0]!.fields.push({
        key: "connectionId",
        value: randomUUID(),
      });
      provider.generate
        .mockResolvedValueOnce(unsafe)
        .mockResolvedValueOnce(unsafe);
      expect((await generate()).status).toBe(502);
      expect((await account()).balance).toBe(100);
      expect(await prisma.zap.count({ where: { userId } })).toBe(0);
      expect(
        await prisma.jonaCreditUsage.count({
          where: { userId, status: "REFUNDED" },
        }),
      ).toBe(2);
    });
    it("does not charge for clarification and refuses to turn it into a draft", async () => {
      provider.generate.mockResolvedValueOnce({
        ...proposal(),
        trigger: null,
        actions: [],
        questions: ["What should start the workflow?"],
      });
      const result = await generate();
      expect(result.status).toBe(201);
      expect(result.body.generation.plan.canCreate).toBe(false);
      expect((await account()).balance).toBe(100);
      expect(
        (
          await request(app)
            .post(
              `/api/v1/workflow-generations/${result.body.generation.id}/draft`,
            )
            .set("Authorization", `Bearer ${token}`)
            .send({})
        ).status,
      ).toBe(400);
    });
    it("enforces ownership for both proposal reads and draft creation", async () => {
      const generated = await generate();
      const id = generated.body.generation.id;
      expect(
        (
          await request(app)
            .get(`/api/v1/workflow-generations/${id}`)
            .set("Authorization", `Bearer ${otherToken}`)
        ).status,
      ).toBe(404);
      expect(
        (
          await request(app)
            .post(`/api/v1/workflow-generations/${id}/draft`)
            .set("Authorization", `Bearer ${otherToken}`)
            .send({})
        ).status,
      ).toBe(404);
    });
    it("rejects another user's BYOK connection without calling the provider", async () => {
      const connection = await prisma.appConnection.create({
        data: {
          userId: otherUserId,
          name: "Private AI key",
          connectorKey: "ai",
          encryptedCredentials: encryptConnectionCredentials({
            provider: "gemini",
            apiKey: "do-not-expose",
          }),
        },
      });
      const denied = await generate({
        ...body(),
        connectionId: connection.id,
      } as ReturnType<typeof body>);
      expect(denied.status).toBe(400);
      expect(provider.generate).not.toHaveBeenCalled();
      expect(JSON.stringify(denied.body)).not.toContain("do-not-expose");
    });
    it("checks balance and hourly quotas before calling a provider", async () => {
      await prisma.$transaction((tx) => ensureJonaAccount(tx, userId));
      await prisma.jonaCreditAccount.update({
        where: { userId },
        data: { balance: 0 },
      });
      expect((await generate()).status).toBe(402);
      expect(provider.generate).not.toHaveBeenCalled();
      await prisma.jonaCreditAccount.update({
        where: { userId },
        data: { balance: 100 },
      });
      await prisma.workflowGeneration.createMany({
        data: Array.from({ length: 5 }, () => ({
          userId,
          requestId: randomUUID(),
          promptHash: "old",
          status: "FAILED",
          expiresAt: new Date(Date.now() + 86400_000),
        })),
      });
      expect((await generate()).status).toBe(429);
      expect(provider.generate).not.toHaveBeenCalled();
    });
    it("recovers a credit reservation left by a crashed generation exactly once", async () => {
      const id = randomUUID();
      await prisma.$transaction(async (tx) => {
        await tx.workflowGeneration.create({
          data: {
            id,
            userId,
            requestId: randomUUID(),
            promptHash: "crashed",
            updatedAt: new Date(Date.now() - 180_000),
            expiresAt: new Date(Date.now() + 86400_000),
          },
        });
        await reserveJonaCredits(tx, {
          userId,
          stepId: id,
          runId: id,
          workflowId: "workflow-builder",
          tier: "builder",
          model: "test",
          credits: 3,
        });
      });
      expect((await account()).balance).toBe(97);
      await expireWorkflowGenerations(prisma);
      await expireWorkflowGenerations(prisma);
      expect((await account()).balance).toBe(100);
      expect(
        (await prisma.workflowGeneration.findUniqueOrThrow({ where: { id } }))
          .status,
      ).toBe("FAILED");
    });
  },
);
