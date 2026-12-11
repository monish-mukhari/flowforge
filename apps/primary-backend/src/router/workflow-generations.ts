import { Router } from "express";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import prisma from "@repo/db/client";
import { decryptConnectionCredentials } from "@repo/db/connection-crypto";
import {
  ensureJonaAccount,
  reserveJonaCredits,
  settleJonaCredits,
  JonaCreditError,
} from "@repo/db/jona-credits";
import { expireWorkflowGenerations } from "@repo/db/workflow-generations";
import { JONA_MODELS } from "@repo/ai/contract";
import { AIActionError } from "@repo/ai/client";
import { logger } from "../logger";
import {
  chatWorkflowInclude,
  workflowFingerprint,
  workflowContext,
  assertChatDraft,
  withExistingAccount,
} from "../jona-conversations";
import {
  WORKFLOW_GENERATION_CREDITS,
  WORKFLOW_GENERATION_LIMIT,
  type WorkflowPlan,
} from "@repo/ai/workflow-plan";
import { authMiddleware } from "../middleware";
import { asyncRoute, HttpError } from "../errors";
import {
  workflowBuilderCatalog,
  validateWorkflowProposal,
  planStepMetadata,
  generateWorkflowPlan,
} from "../workflow-builder";

const inputSchema = z
  .object({
    requestId: z.string().uuid(),
    prompt: z.string().trim().min(1).max(4000),
    provider: z.enum(["gemini", "openai"]).optional(),
    connectionId: z.string().uuid().optional(),
    conversationId: z.string().uuid().optional(),
  })
  .strict()
  .refine((input) => !!input.conversationId || input.prompt.length >= 10, {
    message: "Describe your workflow in at least 10 characters",
    path: ["prompt"],
  })
  .refine((input) => !input.conversationId || !input.connectionId, {
    message: "FlowForge manages the agent model",
    path: ["connectionId"],
  });
const params = z.object({ generationId: z.string().uuid() });
const access = (userId: number) => ({
  connectorKey: "ai",
  status: "ACTIVE",
  OR: [{ userId }, { organization: { members: { some: { userId } } } }],
});
const providers = ["gemini", "openai"] as const;
function managedKey(provider: "gemini" | "openai") {
  if (
    !(process.env.JONA_MANAGED_PROVIDERS ?? "gemini")
      .split(",")
      .map((item) => item.trim())
      .includes(provider) ||
    !(process.env.JONA_MANAGED_TIERS ?? "standard,prime,pro")
      .split(",")
      .map((item) => item.trim())
      .includes("standard")
  )
    return undefined;
  return provider === "gemini"
    ? process.env.GEMINI_API_KEY
    : process.env.OPENAI_API_KEY;
}
async function catalog() {
  const [triggers, actions] = await Promise.all([
    prisma.availableTrigger.findMany({ select: { id: true } }),
    prisma.availableAction.findMany({ select: { id: true } }),
  ]);
  return workflowBuilderCatalog(
    triggers.map((item) => item.id),
    actions.map((item) => item.id),
  );
}
function publicGeneration(generation: {
  id: string;
  status: string;
  definition: Prisma.JsonValue;
  draftId: string | null;
  expiresAt: Date;
  errorCode: string | null;
  conversationId?: string | null;
}) {
  return {
    id: generation.id,
    status: generation.status,
    plan: generation.definition,
    draftId: generation.draftId,
    expiresAt: generation.expiresAt,
    errorCode: generation.errorCode,
    conversationId: generation.conversationId ?? null,
  };
}
const router = Router();
router.use(authMiddleware);
router.get(
  "/agent",
  asyncRoute(async (_req, res) => {
    res.json({
      available: providers.some((provider) => !!managedKey(provider)?.trim()),
    });
  }),
);
router.get(
  "/conversation",
  asyncRoute(async (req, res) => {
    await expireWorkflowGenerations(prisma);
    const conversation = await prisma.jonaConversation.findFirst({
      where: { userId: req.userId! },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      select: { id: true },
    });
    res.json({ conversation });
  }),
);
router.get(
  "/conversations",
  asyncRoute(async (req, res) => {
    const { cursor, limit } = z
      .object({
        cursor: z.string().uuid().optional(),
        limit: z.coerce.number().int().min(1).max(50).default(10),
      })
      .parse(req.query);
    const anchor = cursor
      ? await prisma.jonaConversation.findFirst({
          where: { id: cursor, userId: req.userId! },
          select: { id: true, updatedAt: true },
        })
      : undefined;
    if (cursor && !anchor)
      throw new HttpError(404, "CHAT_NOT_FOUND", "Conversation not found");
    const conversations = await prisma.jonaConversation.findMany({
      where: {
        userId: req.userId!,
        generations: { some: {} },
        ...(anchor
          ? {
              OR: [
                { updatedAt: { lt: anchor.updatedAt } },
                { updatedAt: anchor.updatedAt, id: { lt: anchor.id } },
              ],
            }
          : {}),
      },
      select: { id: true, title: true, draftId: true, updatedAt: true },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: limit + 1,
    });
    const page = conversations.slice(0, limit);
    res.json({
      conversations: page,
      nextCursor: conversations.length > limit ? page.at(-1)!.id : null,
    });
  }),
);
router.post(
  "/conversations",
  asyncRoute(async (req, res) => {
    z.object({})
      .strict()
      .parse(req.body ?? {});
    const userId = req.userId!;
    await expireWorkflowGenerations(prisma);
    const conversation = await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
        await tx.$queryRaw`SELECT "id" FROM "JonaConversation" WHERE "user_id" = ${userId} FOR UPDATE`;
        if (
          await tx.workflowGeneration.findFirst({
            where: { userId, conversationId: { not: null }, status: "PENDING" },
          })
        )
          throw new HttpError(
            409,
            "CHAT_TURN_PENDING",
            "Wait for the current response before starting a new chat.",
          );
        return tx.jonaConversation.create({ data: { userId } });
      },
      { maxWait: 10000, timeout: 10000 },
    );
    res.status(201).json({ conversation });
  }),
);
router.get(
  "/conversations/:conversationId",
  asyncRoute(async (req, res) => {
    const conversationId = z.string().uuid().parse(req.params.conversationId);
    await expireWorkflowGenerations(prisma);
    const conversation = await prisma.jonaConversation.findFirst({
      where: { id: conversationId, userId: req.userId! },
      include: {
        generations: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            message: true,
            status: true,
            definition: true,
            draftId: true,
            expiresAt: true,
            errorCode: true,
          },
        },
        draft: {
          select: {
            id: true,
            name: true,
            status: true,
            publishedVersion: true,
          },
        },
      },
    });
    if (!conversation)
      throw new HttpError(404, "CHAT_NOT_FOUND", "Conversation not found");
    res.json({
      conversation: {
        ...conversation,
        generations: conversation.generations.map((item) => ({
          ...publicGeneration(item),
          message: item.message,
        })),
      },
    });
  }),
);
router.delete(
  "/conversations/:conversationId",
  asyncRoute(async (req, res) => {
    const conversationId = z.string().uuid().parse(req.params.conversationId);
    const userId = req.userId!;
    await expireWorkflowGenerations(prisma);
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "JonaConversation" WHERE "id" = ${conversationId} AND "user_id" = ${userId} FOR UPDATE`;
      const conversation = await tx.jonaConversation.findFirst({
        where: { id: conversationId, userId },
        select: { id: true },
      });
      if (!conversation)
        throw new HttpError(404, "CHAT_NOT_FOUND", "Conversation not found");
      if (
        await tx.workflowGeneration.findFirst({
          where: { conversationId, status: "PENDING" },
          select: { id: true },
        })
      )
        throw new HttpError(
          409,
          "CHAT_TURN_PENDING",
          "Wait for Jona to finish responding before deleting this chat.",
        );
      // Retain credit and idempotency records, while erasing the dialogue.
      await tx.workflowGeneration.updateMany({
        where: { conversationId, status: "READY" },
        data: { status: "DISCARDED" },
      });
      await tx.workflowGeneration.updateMany({
        where: { conversationId },
        data: {
          conversationId: null,
          message: null,
          definition: Prisma.DbNull,
          baseWorkflowHash: null,
        },
      });
      await tx.jonaConversation.delete({ where: { id: conversationId } });
    });
    res.status(204).end();
  }),
);
router.get(
  "/options",
  asyncRoute(async (req, res) => {
    const [account, connections] = await Promise.all([
      prisma.$transaction((tx) => ensureJonaAccount(tx, req.userId!)),
      prisma.appConnection.findMany({
        where: access(req.userId!),
        select: { id: true, name: true, encryptedCredentials: true },
      }),
    ]);
    const options: {
      id: string;
      name: string;
      provider: "gemini" | "openai";
      connectionId: string | null;
    }[] = providers
      .filter((provider) => managedKey(provider)?.trim())
      .map((provider) => ({
        id: `managed:${provider}`,
        name: `FlowForge · ${provider === "gemini" ? "Gemini" : "OpenAI"}`,
        provider,
        connectionId: null,
      }));
    for (const connection of connections) {
      try {
        const credentials = decryptConnectionCredentials(
          connection.encryptedCredentials,
        );
        if (
          credentials.provider === "gemini" ||
          credentials.provider === "openai"
        )
          options.push({
            id: `connection:${connection.id}`,
            name: `${connection.name} · Your key`,
            provider: credentials.provider,
            connectionId: connection.id,
          });
      } catch {
        /* An unusable connection cannot be offered for generation. */
      }
    }
    res.json({
      options,
      balance: account.balance,
      credits: WORKFLOW_GENERATION_CREDITS,
      hourlyLimit: WORKFLOW_GENERATION_LIMIT,
    });
  }),
);

router.get(
  "/:generationId",
  asyncRoute(async (req, res) => {
    const { generationId } = params.parse(req.params);
    await expireWorkflowGenerations(prisma);
    const generation = await prisma.workflowGeneration.findFirst({
      where: { id: generationId, userId: req.userId! },
    });
    if (!generation)
      throw new HttpError(
        404,
        "GENERATION_NOT_FOUND",
        "Workflow proposal not found",
      );
    res.json({ generation: publicGeneration(generation) });
  }),
);

router.post(
  "/",
  asyncRoute(async (req, res) => {
    const parsed = inputSchema.parse(req.body);
    const provider = parsed.conversationId
      ? providers.find((item) => managedKey(item)?.trim())
      : (parsed.provider ?? providers.find((item) => managedKey(item)?.trim()));
    if (!provider)
      throw new HttpError(
        503,
        "WORKFLOW_BUILDER_UNAVAILABLE",
        "The FlowForge agent is temporarily unavailable. Please try again later.",
      );
    const input = { ...parsed, provider };
    const userId = req.userId!;
    const promptHash = createHash("sha256")
      .update(
        JSON.stringify({
          prompt: input.prompt,
          provider: input.provider,
          connectionId: input.connectionId ?? null,
          ...(input.conversationId
            ? { conversationId: input.conversationId }
            : {}),
        }),
      )
      .digest("hex");
    await expireWorkflowGenerations(prisma);
    const existing = await prisma.workflowGeneration.findUnique({
      where: { userId_requestId: { userId, requestId: input.requestId } },
    });
    if (existing) {
      if (existing.promptHash !== promptHash)
        throw new HttpError(
          409,
          "GENERATION_REQUEST_REUSED",
          "This request was already used for a different description",
        );
      if (existing.expiresAt < new Date())
        throw new HttpError(
          410,
          "GENERATION_EXPIRED",
          "This proposal expired. Generate a new proposal.",
        );
      res
        .status(existing.status === "PENDING" ? 202 : 200)
        .json({ generation: publicGeneration(existing) });
      return;
    }
    let apiKey: string | undefined;
    if (input.connectionId) {
      const connection = await prisma.appConnection.findFirst({
        where: { ...access(userId), id: input.connectionId },
      });
      if (!connection)
        throw new HttpError(
          400,
          "GENERATION_CONNECTION_UNAVAILABLE",
          "Choose an available AI key connection",
        );
      let credentials: Record<string, unknown>;
      try {
        credentials = decryptConnectionCredentials(
          connection.encryptedCredentials,
        );
      } catch {
        throw new HttpError(
          400,
          "GENERATION_CONNECTION_UNAVAILABLE",
          "Reconnect your AI key account",
        );
      }
      if (
        credentials.provider !== input.provider ||
        typeof credentials.apiKey !== "string"
      )
        throw new HttpError(
          400,
          "GENERATION_CONNECTION_MISMATCH",
          "Choose a key for the selected provider",
        );
      apiKey = credentials.apiKey;
    } else apiKey = managedKey(input.provider);
    if (!apiKey?.trim())
      throw new HttpError(
        503,
        "WORKFLOW_BUILDER_UNAVAILABLE",
        "This AI provider is not configured. Choose an available provider or connect your own key.",
      );
    const supported = await catalog();
    if (!supported.triggers.length || !supported.actions.length)
      throw new HttpError(
        503,
        "WORKFLOW_CATALOG_UNAVAILABLE",
        "The workflow catalog is not available yet",
      );
    const model = JONA_MODELS.find(
      (item) => item.provider === input.provider && item.tier === "standard",
    )!.id;
    let context: string | undefined;
    let sourcePrompt = input.prompt;
    let baseWorkflowHash: string | undefined;
    let repeatedGeneration: Awaited<
      ReturnType<typeof prisma.workflowGeneration.findUnique>
    >;
    const id = randomUUID();
    try {
      await prisma.$transaction(async (tx) => {
        if (input.conversationId) {
          await tx.$queryRaw`SELECT "id" FROM "JonaConversation" WHERE "id" = ${input.conversationId} AND "user_id" = ${userId} FOR UPDATE`;
          const chat = await tx.jonaConversation.findFirst({
            where: { id: input.conversationId, userId },
            include: {
              draft: { include: chatWorkflowInclude },
              generations: { orderBy: { createdAt: "desc" }, take: 20 },
            },
          });
          if (!chat)
            throw new HttpError(
              404,
              "CHAT_NOT_FOUND",
              "Conversation not found",
            );
          const repeat = chat.generations.find(
            (item) => item.requestId === input.requestId,
          );
          if (repeat) {
            if (repeat.promptHash !== promptHash)
              throw new HttpError(
                409,
                "GENERATION_REQUEST_REUSED",
                "This request was already used for another message",
              );
            repeatedGeneration = repeat;
            return;
          }
          const pending = chat.generations.find(
            (item) =>
              item.status === "PENDING" ||
              (item.status === "READY" &&
                (item.definition as unknown as WorkflowPlan)?.canCreate),
          );
          if (pending)
            throw new HttpError(
              409,
              "CHAT_TURN_PENDING",
              "Finish the previous message before sending another.",
            );
          if (
            chat.latestGenerationId &&
            !chat.draftId &&
            chat.generations.some((item) => item.status === "CREATED")
          )
            throw new HttpError(
              409,
              "CHAT_DRAFT_REMOVED",
              "This workflow was deleted. Start a new chat.",
            );
          if (chat.draftId) assertChatDraft(chat.draft, userId);
          const history = chat.generations
            .slice(0, 6)
            .slice()
            .reverse()
            .map((item) => ({
              request: item.message,
              status: item.status,
              reply: item.status === "DISCARDED" ? null : item.definition,
            }));
          sourcePrompt = [
            ...chat.generations.map((item) => item.message ?? ""),
            input.prompt,
          ].join("\n");
          context = JSON.stringify({
            history,
            currentWorkflow: chat.draft
              ? workflowContext(chat.draft, supported)
              : null,
          });
          sourcePrompt += `\n${chat.draft ? JSON.stringify(workflowContext(chat.draft, supported)) : ""}`;
          baseWorkflowHash = chat.draft
            ? workflowFingerprint(chat.draft)
            : undefined;
          await tx.jonaConversation.update({
            where: { id: chat.id },
            data: {
              latestGenerationId: id,
              title:
                chat.title === "New workflow"
                  ? input.prompt.slice(0, 80)
                  : chat.title,
            },
          });
        }
        await ensureJonaAccount(tx, userId);
        await tx.$queryRaw`SELECT "user_id" FROM "JonaCreditAccount" WHERE "user_id" = ${userId} FOR UPDATE`;
        const recent = await tx.workflowGeneration.count({
          where: { userId, createdAt: { gt: new Date(Date.now() - 3600_000) } },
        });
        if (recent >= WORKFLOW_GENERATION_LIMIT)
          throw new HttpError(
            429,
            "GENERATION_LIMIT_REACHED",
            "You have reached the hourly workflow-generation limit. Try again later.",
          );
        await tx.workflowGeneration.create({
          data: {
            id,
            userId,
            requestId: input.requestId,
            promptHash,
            conversationId: input.conversationId,
            message: input.conversationId ? input.prompt : undefined,
            baseWorkflowHash,
            expiresAt: new Date(Date.now() + 86400_000),
          },
        });
        await reserveJonaCredits(tx, {
          userId,
          stepId: id,
          runId: id,
          workflowId: "workflow-builder",
          tier: "builder",
          model,
          credits: WORKFLOW_GENERATION_CREDITS,
        });
      });
      if (repeatedGeneration!) {
        res
          .status(repeatedGeneration.status === "PENDING" ? 202 : 200)
          .json({ generation: publicGeneration(repeatedGeneration) });
        return;
      }
    } catch (error) {
      if (error instanceof JonaCreditError)
        throw new HttpError(
          402,
          "JONA_INSUFFICIENT_CREDITS",
          `You need ${WORKFLOW_GENERATION_CREDITS} Jona credits to generate a workflow`,
        );
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const duplicate = await prisma.workflowGeneration.findUnique({
          where: { userId_requestId: { userId, requestId: input.requestId } },
        });
        if (duplicate && duplicate.promptHash === promptHash) {
          res
            .status(duplicate.status === "PENDING" ? 202 : 200)
            .json({ generation: publicGeneration(duplicate) });
          return;
        }
        throw new HttpError(
          409,
          "GENERATION_REQUEST_REUSED",
          "This generation request has already been used",
        );
      }
      throw error;
    }
    try {
      const plan = await generateWorkflowPlan(
        {
          prompt: input.prompt,
          provider: input.provider,
          model,
          apiKey,
          catalog: supported,
          signal: AbortSignal.timeout(60_000),
          context,
        },
        sourcePrompt,
      );
      const generation = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "WorkflowGeneration" WHERE "id" = ${id} FOR UPDATE`;
        const changed = await tx.workflowGeneration.updateMany({
          where: { id, status: "PENDING" },
          data: {
            status: "READY",
            definition: plan as unknown as Prisma.InputJsonValue,
          },
        });
        if (!changed.count)
          throw new HttpError(
            409,
            "GENERATION_EXPIRED",
            "This generation timed out. Your credits were refunded.",
          );
        await settleJonaCredits(tx, id, plan.canCreate);
        return tx.workflowGeneration.findUniqueOrThrow({ where: { id } });
      });
      res.status(201).json({ generation: publicGeneration(generation) });
    } catch (error) {
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "WorkflowGeneration" WHERE "id" = ${id} FOR UPDATE`;
        await tx.workflowGeneration.updateMany({
          where: { id, status: "PENDING" },
          data: {
            status: "FAILED",
            errorCode:
              error instanceof HttpError
                ? error.code
                : error instanceof AIActionError
                  ? error.message
                  : "WORKFLOW_GENERATION_FAILED",
          },
        });
        await settleJonaCredits(tx, id, false);
      });
      if (error instanceof HttpError) throw error;
      if (error instanceof AIActionError) {
        logger.warn(
          { generationId: id, provider: input.provider, code: error.message },
          "workflow generation failed",
        );
        if (error.message === "WORKFLOW_GENERATION_TIMEOUT")
          throw new HttpError(
            504,
            "WORKFLOW_GENERATION_TIMEOUT",
            "The AI provider took too long. Your credits were refunded. Try again.",
          );
        if (error.message === "WORKFLOW_GENERATION_PROVIDER_429")
          throw new HttpError(
            503,
            "WORKFLOW_GENERATION_CAPACITY",
            "This AI account has reached its provider limit. Your credits were refunded. Try another account or try again later.",
          );
        if (/WORKFLOW_GENERATION_PROVIDER_(401|403|404)$/.test(error.message))
          throw new HttpError(
            503,
            "WORKFLOW_BUILDER_UNAVAILABLE",
            "The selected AI account or model is unavailable. Your credits were refunded. Reconnect your key or choose another provider.",
          );
      }
      throw new HttpError(
        502,
        "WORKFLOW_GENERATION_FAILED",
        "Jona could not finish the workflow proposal. Your credits were refunded. Try again or choose another provider.",
      );
    }
  }),
);

router.post(
  "/:generationId/discard",
  asyncRoute(async (req, res) => {
    const { generationId } = params.parse(req.params);
    z.object({})
      .strict()
      .parse(req.body ?? {});
    const changed = await prisma.workflowGeneration.updateMany({
      where: {
        id: generationId,
        userId: req.userId!,
        status: "READY",
        conversationId: { not: null },
      },
      data: { status: "DISCARDED" },
    });
    if (!changed.count)
      throw new HttpError(
        409,
        "CHAT_REPLY_UNAVAILABLE",
        "Only an unapplied chat reply can be discarded.",
      );
    res.json({ discarded: true });
  }),
);
router.post(
  "/:generationId/draft",
  asyncRoute(async (req, res) => {
    const { generationId } = params.parse(req.params);
    z.object({})
      .strict()
      .parse(req.body ?? {});
    const userId = req.userId!;
    const supported = await catalog();
    const draft = await prisma.$transaction(
      async (tx) => {
        // Match chat deletion's lock order: conversation, then generation.
        const initial = await tx.workflowGeneration.findFirst({
          where: { id: generationId, userId },
          select: { conversationId: true },
        });
        if (initial?.conversationId)
          await tx.$queryRaw`SELECT "id" FROM "JonaConversation" WHERE "id" = ${initial.conversationId} AND "user_id" = ${userId} FOR UPDATE`;
        await tx.$queryRaw`SELECT "id" FROM "WorkflowGeneration" WHERE "id" = ${generationId} AND "user_id" = ${userId} FOR UPDATE`;
        const generation = await tx.workflowGeneration.findFirst({
          where: { id: generationId, userId },
        });
        if (!generation)
          throw new HttpError(
            404,
            "GENERATION_NOT_FOUND",
            "Workflow proposal not found",
          );
        let chat = null;
        if (generation.conversationId) {
          chat = await tx.jonaConversation.findFirst({
            where: { id: generation.conversationId, userId },
          });
          if (!chat)
            throw new HttpError(
              404,
              "CHAT_NOT_FOUND",
              "Conversation not found",
            );
        }
        if (generation.draftId) return { id: generation.draftId };
        if (generation.status === "CREATED")
          throw new HttpError(
            410,
            "GENERATION_DRAFT_REMOVED",
            "This draft was deleted. Generate a new proposal.",
          );
        if (generation.expiresAt < new Date())
          throw new HttpError(
            410,
            "GENERATION_EXPIRED",
            "This proposal expired. Generate a new proposal.",
          );
        if (generation.status !== "READY")
          throw new HttpError(
            409,
            "GENERATION_NOT_READY",
            "Wait for a completed workflow proposal",
          );
        const stored = generation.definition as unknown as WorkflowPlan;
        const {
          canCreate: _canCreate,
          requirements: _requirements,
          ...proposal
        } = stored;
        const plan = validateWorkflowProposal(proposal, supported);
        if (!plan.canCreate || !plan.trigger)
          throw new HttpError(
            400,
            "GENERATION_NEEDS_DETAILS",
            "Refine the description before creating a draft",
          );
        if (chat && chat.latestGenerationId !== generation.id)
          throw new HttpError(
            409,
            "CHAT_STALE_REPLY",
            "A newer message exists. Refresh this conversation.",
          );
        if (chat?.draftId) {
          await tx.$queryRaw`SELECT "id" FROM "Zap" WHERE "id" = ${chat.draftId} FOR UPDATE`;
          const current = await tx.zap.findUnique({
            where: { id: chat.draftId },
            include: chatWorkflowInclude,
          });
          assertChatDraft(current, userId);
          if (
            !current ||
            workflowFingerprint(current) !== generation.baseWorkflowHash
          )
            throw new HttpError(
              409,
              "CHAT_WORKFLOW_CHANGED",
              "The workflow changed while Jona was responding. Discard this reply and send your request again.",
            );
          await tx.trigger.update({
            where: { zapId: current.id },
            data: {
              triggerId: plan.trigger.id,
              metadata: withExistingAccount(
                plan.trigger,
                current.trigger
                  ? {
                      id: current.trigger.triggerId,
                      metadata: current.trigger.metadata,
                    }
                  : undefined,
              ),
            },
          });
          await tx.action.deleteMany({ where: { zapId: current.id } });
          const used = new Set<string>();
          await tx.action.createMany({
            data: plan.actions.map((step, sortingOrder) => {
              const prior = current.actions.find(
                (action) =>
                  !used.has(action.id) &&
                  action.actionId === step.id &&
                  ((action.metadata as Record<string, unknown>)?.event ??
                    null) === step.event,
              );
              const matches = (id: string, metadata: Prisma.JsonValue) =>
                id === step.id &&
                ((metadata as Record<string, unknown>)?.event ?? null) ===
                  step.event;
              const unambiguous =
                current.actions.filter((action) =>
                  matches(action.actionId, action.metadata),
                ).length === 1 &&
                plan.actions.filter(
                  (action) =>
                    action.id === step.id && action.event === step.event,
                ).length === 1;
              if (prior) used.add(prior.id);
              return {
                zapId: current.id,
                actionId: step.id,
                sortingOrder,
                metadata: withExistingAccount(
                  step,
                  prior && unambiguous
                    ? { id: prior.actionId, metadata: prior.metadata }
                    : undefined,
                ),
              };
            }),
          });
          await tx.zap.update({
            where: { id: current.id },
            data: { name: plan.name, description: plan.description },
          });
          await tx.workflowGeneration.update({
            where: { id: generation.id },
            data: { status: "CREATED", draftId: current.id },
          });
          await tx.jonaConversation.update({
            where: { id: chat.id },
            data: { title: plan.name },
          });
          return { id: current.id };
        }
        const zap = await tx.zap.create({
          data: {
            userId,
            name: plan.name,
            description: plan.description,
            status: "DRAFT",
            triggerId: "",
            webhookSecret: randomBytes(32).toString("base64url"),
            actions: {
              create: plan.actions.map((action, sortingOrder) => ({
                actionId: action.id,
                sortingOrder,
                metadata: planStepMetadata(action),
              })),
            },
          },
        });
        const trigger = await tx.trigger.create({
          data: {
            zapId: zap.id,
            triggerId: plan.trigger.id,
            metadata: planStepMetadata(plan.trigger),
          },
        });
        await tx.zap.update({
          where: { id: zap.id },
          data: { triggerId: trigger.id },
        });
        await tx.workflowGeneration.update({
          where: { id: generationId },
          data: { status: "CREATED", draftId: zap.id },
        });
        if (chat)
          await tx.jonaConversation.update({
            where: { id: chat.id },
            data: { draftId: zap.id, title: plan.name },
          });
        return zap;
      },
      { maxWait: 10000, timeout: 10000 },
    );
    res.status(201).json({ zapId: draft.id });
  }),
);
export const workflowGenerationsRouter = router;
