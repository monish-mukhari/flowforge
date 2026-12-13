import type { Prisma } from "@prisma/client";
import prisma from "@repo/db/client";
import { HttpError } from "../../errors";

export const workflowInclude = {
  actions: { include: { type: true }, orderBy: { sortingOrder: "asc" } },
  trigger: { include: { type: true } },
  organization: { select: { id: true, name: true } },
  _count: { select: { versions: true } },
  connectorStates: {
    select: {
      versionId: true,
      version: { select: { version: true } },
      lastError: true,
      updatedAt: true,
    },
  },
  gmailStates: {
    select: {
      versionId: true,
      version: { select: { version: true } },
      lastError: true,
      updatedAt: true,
    },
  },
} satisfies Prisma.ZapInclude;
type AccessRole = "OWNER" | "ADMIN" | "EDITOR" | "VIEWER";
export const roleRank: Record<AccessRole, number> = {
  VIEWER: 0,
  EDITOR: 1,
  ADMIN: 2,
  OWNER: 3,
};

export async function requireWorkflowAccess(
  userId: number,
  zapId: string,
  minimum: AccessRole = "EDITOR",
) {
  const workflow = await prisma.zap.findUnique({
    where: { id: zapId },
    include: workflowInclude,
  });
  if (!workflow)
    throw new HttpError(404, "WORKFLOW_NOT_FOUND", "Workflow not found");
  let accessRole: AccessRole | null =
    workflow.userId === userId ? "OWNER" : null;
  if (!accessRole && workflow.organizationId) {
    const member = await prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId: workflow.organizationId,
          userId,
        },
      },
      select: { role: true },
    });
    accessRole = member?.role ?? null;
  }
  if (!accessRole)
    throw new HttpError(404, "WORKFLOW_NOT_FOUND", "Workflow not found");
  if (roleRank[accessRole] < roleRank[minimum])
    throw new HttpError(
      403,
      "WORKFLOW_ROLE_REQUIRED",
      `${minimum.toLowerCase()} access is required for this workflow`,
    );
  return { workflow, accessRole };
}

export async function findOwnedWorkflow(
  userId: number,
  zapId: string,
  minimum: AccessRole = "EDITOR",
) {
  const { workflow } = await requireWorkflowAccess(userId, zapId, minimum);
  return workflow;
}
