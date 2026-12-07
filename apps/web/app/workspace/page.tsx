"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Select } from "../../components/Select";
import { PageHeader } from "../../components/PageHeader";
import { DashboardShell } from "../../components/DashboardShell";
import { AppIcon } from "../../components/AppIcon";
import { api, getErrorMessage } from "../../lib/api";

type Role = "OWNER" | "ADMIN" | "EDITOR" | "VIEWER";
type Organization = { id: string; name: string; slug: string; role: Role };
type Member = {
  id: string;
  userId: number;
  role: Role;
  user: { id: number; name: string; email: string };
};
type Overview = {
  role: Role;
  workflows: Array<{
    id: string;
    name: string;
    status: string;
    updatedAt: string;
    user: { name: string; email: string };
    trigger: { type: { id: string; name: string } } | null;
    actions: Array<{ id: string; type: { id: string; name: string } }>;
  }>;
  connections: Array<{
    id: string;
    name: string;
    connectorKey: string;
    status: string;
    externalAccountName: string | null;
  }>;
  invitations: Array<{
    id: string;
    email: string;
    role: Role;
    expiresAt: string;
  }>;
  approvals: Array<{
    id: string;
    status: string;
    note: string | null;
    createdAt: string;
    zap: { id: string; name: string };
    requestedBy: { name: string; email: string };
  }>;
  events: Array<{
    id: string;
    action: string;
    resourceType: string;
    createdAt: string;
    actor: { name: string; email: string } | null;
  }>;
};
const emptyOverview: Overview = {
  role: "VIEWER",
  workflows: [],
  connections: [],
  invitations: [],
  approvals: [],
  events: [],
};

export default function WorkspacePage() {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [selected, setSelected] = useState<Organization | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [overview, setOverview] = useState<Overview>(emptyOverview);
  const [tab, setTab] = useState<
    "workflows" | "members" | "connections" | "approvals" | "activity"
  >("workflows");
  const [workspaceName, setWorkspaceName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("EDITOR");
  const [inviteLink, setInviteLink] = useState("");
  const [error, setError] = useState("");
  const canManage = overview.role === "OWNER" || overview.role === "ADMIN";

  async function loadWorkspace(organization: Organization) {
    setError("");
    try {
      const [memberResponse, overviewResponse] = await Promise.all([
        api.get(`/api/v1/organizations/${organization.id}/members`),
        api.get(`/api/v1/organizations/${organization.id}/overview`),
      ]);
      setMembers(memberResponse.data.members);
      setOverview(overviewResponse.data);
    } catch (caught) {
      setError(getErrorMessage(caught));
    }
  }
  useEffect(() => {
    api
      .get("/api/v1/organizations")
      .then((response) => {
        const items = response.data.organizations as Organization[];
        setOrganizations(items);
        setSelected(items[0] ?? null);
      })
      .catch((caught) => setError(getErrorMessage(caught)));
  }, []);
  useEffect(() => {
    if (selected) void loadWorkspace(selected);
  }, [selected]);

  async function createWorkspace() {
    if (!workspaceName.trim()) return;
    try {
      const response = await api.post("/api/v1/organizations", {
        name: workspaceName,
      });
      const next = {
        ...response.data.organization,
        role: "OWNER",
      } as Organization;
      setOrganizations((current) => [...current, next]);
      setSelected(next);
      setWorkspaceName("");
    } catch (caught) {
      setError(getErrorMessage(caught));
    }
  }
  async function invite() {
    if (!selected || !inviteEmail.trim()) return;
    try {
      const response = await api.post(
        `/api/v1/organizations/${selected.id}/invitations`,
        { email: inviteEmail, role: inviteRole },
      );
      setInviteLink(
        `${window.location.origin}/workspace/invite/${String(response.data.token)}`,
      );
      setInviteEmail("");
      await loadWorkspace(selected);
    } catch (caught) {
      setError(getErrorMessage(caught));
    }
  }
  async function changeRole(member: Member, role: Role) {
    if (!selected) return;
    try {
      await api.patch(
        `/api/v1/organizations/${selected.id}/members/${member.userId}`,
        { role },
      );
      await loadWorkspace(selected);
    } catch (caught) {
      setError(getErrorMessage(caught));
    }
  }
  async function removeMember(member: Member) {
    if (!selected) return;
    try {
      await api.delete(
        `/api/v1/organizations/${selected.id}/members/${member.userId}`,
      );
      await loadWorkspace(selected);
    } catch (caught) {
      setError(getErrorMessage(caught));
    }
  }
  async function unshareWorkflow(zapId: string) {
    if (!selected) return;
    try {
      await api.delete(
        `/api/v1/organizations/${selected.id}/workflows/${zapId}`,
      );
      await loadWorkspace(selected);
    } catch (caught) {
      setError(getErrorMessage(caught));
    }
  }
  async function unshareConnection(connectionId: string) {
    if (!selected) return;
    try {
      await api.delete(
        `/api/v1/organizations/${selected.id}/connections/${connectionId}`,
      );
      await loadWorkspace(selected);
    } catch (caught) {
      setError(getErrorMessage(caught));
    }
  }
  async function requestApproval(zapId: string) {
    if (!selected) return;
    try {
      await api.post(`/api/v1/organizations/${selected.id}/approvals`, {
        zapId,
      });
      setTab("approvals");
      await loadWorkspace(selected);
    } catch (caught) {
      setError(getErrorMessage(caught));
    }
  }
  async function reviewApproval(id: string, status: "APPROVED" | "REJECTED") {
    if (!selected) return;
    try {
      await api.post(
        `/api/v1/organizations/${selected.id}/approvals/${id}/review`,
        { status },
      );
      await loadWorkspace(selected);
    } catch (caught) {
      setError(getErrorMessage(caught));
    }
  }

  return (
    <DashboardShell>
      <main className="workspace-page">
        <PageHeader title="Workspace" />
        {error && (
          <div className="mt-5 rounded-lg bg-danger-soft p-4 text-sm text-danger">
            {error}
          </div>
        )}
        <div className="grid gap-6 xl:grid-cols-[240px_minmax(0,1fr)]">
          <aside className="h-fit min-w-0 rounded-lg border border-border bg-surface p-3">
            <div className="mb-2 px-3 text-xs font-medium uppercase tracking-[0.12em] text-subtle">
              Your workspaces
            </div>
            <Select
              label="Select workspace"
              value={selected?.id ?? ""}
              onChange={(id) =>
                setSelected(
                  organizations.find(
                    (organization) => organization.id === id,
                  ) ?? null,
                )
              }
              options={organizations.map((organization) => ({
                value: organization.id,
                label: organization.name,
                description: `Your access: ${organization.role.toLowerCase()}`,
              }))}
              placeholder="No workspaces yet"
              className="w-full"
            />
            <div className="mt-4 border-t border-surface-strong pt-4">
              <input
                value={workspaceName}
                onChange={(event) => setWorkspaceName(event.target.value)}
                placeholder="Workspace name"
                className="w-full rounded-lg border border-border-strong px-3 py-2 text-sm"
              />
              <button
                onClick={() => void createWorkspace()}
                className="button button-primary mt-2 w-full"
              >
                Create workspace
              </button>
            </div>
          </aside>
          <section className="min-w-0">
            <div className="card p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-medium">
                    {selected?.name ?? "Select a workspace"}
                  </h2>
                  <p className="mt-1 text-xs text-subtle">
                    Your access: <strong>{overview.role}</strong>
                  </p>
                </div>
                <div className="flex -space-x-2">
                  {members.slice(0, 5).map((member) => (
                    <span
                      key={member.id}
                      title={`${member.user.name} · ${member.role}`}
                      className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-accent text-xs font-medium text-accent-foreground"
                    >
                      {member.user.name.charAt(0).toUpperCase()}
                    </span>
                  ))}
                </div>
              </div>
              <nav className="mt-6 flex gap-1 overflow-x-auto border-b border-surface-strong">
                {(
                  [
                    "workflows",
                    "members",
                    "connections",
                    "approvals",
                    "activity",
                  ] as const
                ).map((item) => (
                  <button
                    key={item}
                    onClick={() => setTab(item)}
                    className={`whitespace-nowrap border-b-2 px-3 py-2 text-xs font-medium capitalize ${tab === item ? "border-accent text-accent-ink" : "border-transparent text-secondary"}`}
                  >
                    {item}
                    {item === "workflows"
                      ? ` (${overview.workflows.length})`
                      : item === "members"
                        ? ` (${members.length})`
                        : ""}
                  </button>
                ))}
              </nav>
              {tab === "workflows" && (
                <div className="mt-5 space-y-3">
                  {overview.workflows.length === 0 ? (
                    <Empty text="No workflows are shared with this workspace yet. Open a workflow and use ‘Share to workspace’." />
                  ) : (
                    overview.workflows.map((workflow) => (
                      <div
                        key={workflow.id}
                        className="flex flex-col justify-between gap-4 rounded-lg border border-surface-strong p-4 sm:flex-row sm:items-center"
                      >
                        <Link
                          href={`/zap/${workflow.id}`}
                          className="flex min-w-0 items-center gap-3"
                        >
                          <AppIcon app={workflow.trigger?.type} />
                          <div className="min-w-0">
                            <div className="truncate font-medium">
                              {workflow.name}
                            </div>
                            <div className="mt-1 text-xs text-subtle">
                              Owner: {workflow.user.name} · {workflow.status}
                            </div>
                          </div>
                        </Link>
                        <div className="flex gap-2">
                          {overview.role === "EDITOR" && (
                            <button
                              onClick={() => void requestApproval(workflow.id)}
                              className="rounded-lg border border-border-strong px-3 py-2 text-xs font-medium"
                            >
                              Request publish approval
                            </button>
                          )}
                          {canManage && (
                            <button
                              onClick={() => void unshareWorkflow(workflow.id)}
                              className="rounded-lg border border-danger-border px-3 py-2 text-xs font-medium text-danger"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
              {tab === "members" && (
                <div className="mt-5">
                  <div className="mb-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {[
                      { role: "OWNER", text: "Full control and ownership" },
                      {
                        role: "ADMIN",
                        text: "Manage people, assets and approvals",
                      },
                      {
                        role: "EDITOR",
                        text: "Edit and run; request publishing",
                      },
                      {
                        role: "VIEWER",
                        text: "View workflows and run history",
                      },
                    ].map((item) => (
                      <div
                        key={item.role}
                        className="rounded-lg bg-background p-3"
                      >
                        <div className="text-xs font-medium text-accent-ink">
                          {item.role}
                        </div>
                        <div className="mt-1 text-xs text-secondary">
                          {item.text}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="divide-y divide-[#eee9e4]">
                    {members.map((member) => (
                      <div
                        key={member.id}
                        className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:flex-wrap sm:items-center"
                      >
                        <div>
                          <div className="font-medium">{member.user.name}</div>
                          <div className="text-xs text-subtle">
                            {member.user.email}
                          </div>
                        </div>
                        {canManage && member.role !== "OWNER" ? (
                          <div className="flex gap-2">
                            <Select
                              label={`Role for ${member.user.name}`}
                              value={member.role}
                              onChange={(value) =>
                                void changeRole(member, value as Role)
                              }
                              options={[
                                { value: "ADMIN", label: "Admin" },
                                { value: "EDITOR", label: "Editor" },
                                { value: "VIEWER", label: "Viewer" },
                              ]}
                            />
                            <button
                              onClick={() => void removeMember(member)}
                              className="rounded-lg border border-danger-border px-3 py-2 text-xs font-medium text-danger"
                            >
                              Remove
                            </button>
                          </div>
                        ) : (
                          <span className="rounded-full bg-surface-strong px-3 py-1 text-xs font-medium">
                            {member.role}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                  {canManage && (
                    <div className="mt-5 rounded-lg bg-background p-4">
                      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_144px_auto]">
                        <input
                          value={inviteEmail}
                          onChange={(event) =>
                            setInviteEmail(event.target.value)
                          }
                          type="email"
                          placeholder="teammate@company.com"
                          className="min-w-0 rounded-lg border border-border-strong px-3 py-2 text-sm"
                        />
                        <Select
                          label="Invitation role"
                          value={inviteRole}
                          onChange={(value) => setInviteRole(value as Role)}
                          className="w-full"
                          options={[
                            { value: "ADMIN", label: "Admin" },
                            { value: "EDITOR", label: "Editor" },
                            { value: "VIEWER", label: "Viewer" },
                          ]}
                        />
                        <button
                          onClick={() => void invite()}
                          className="button button-primary text-sm"
                        >
                          Invite
                        </button>
                      </div>
                      {inviteLink && (
                        <div className="card mt-3 border-success-border p-3">
                          <p className="text-xs font-medium text-success">
                            Invitation created
                          </p>
                          <p className="mt-1 break-all font-mono text-xs">
                            {inviteLink}
                          </p>
                          <button
                            onClick={() =>
                              void navigator.clipboard.writeText(inviteLink)
                            }
                            className="mt-2 text-xs font-medium text-accent-ink"
                          >
                            Copy link
                          </button>
                        </div>
                      )}
                      {overview.invitations.length > 0 && (
                        <div className="mt-4 text-xs text-secondary">
                          Pending:{" "}
                          {overview.invitations
                            .map((invite) => `${invite.email} (${invite.role})`)
                            .join(", ")}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
              {tab === "connections" && (
                <div className="mt-5 space-y-3">
                  {overview.connections.length === 0 ? (
                    <Empty text="No connections are shared. Connection owners can share them from the Connections page." />
                  ) : (
                    overview.connections.map((connection) => (
                      <div
                        key={connection.id}
                        className="flex items-center justify-between gap-3 rounded-lg border border-surface-strong p-4"
                      >
                        <div>
                          <div className="font-medium">{connection.name}</div>
                          <div className="mt-1 text-xs text-subtle">
                            {connection.connectorKey} ·{" "}
                            {connection.externalAccountName ??
                              "Reusable credentials"}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-success-soft px-3 py-1 text-xs font-medium text-success">
                            {connection.status}
                          </span>
                          {canManage && (
                            <button
                              onClick={() =>
                                void unshareConnection(connection.id)
                              }
                              className="rounded-lg border border-danger-border px-3 py-2 text-xs font-medium text-danger"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
              {tab === "approvals" && (
                <div className="mt-5 space-y-3">
                  {overview.approvals.length === 0 ? (
                    <Empty text="No publishing approvals have been requested." />
                  ) : (
                    overview.approvals.map((approval) => (
                      <div
                        key={approval.id}
                        className="flex flex-col justify-between gap-3 rounded-lg border border-surface-strong p-4 sm:flex-row sm:items-center"
                      >
                        <div>
                          <Link
                            href={`/zap/${approval.zap.id}`}
                            className="font-medium hover:text-accent-ink"
                          >
                            {approval.zap.name}
                          </Link>
                          <div className="mt-1 text-xs text-subtle">
                            Requested by {approval.requestedBy.name} ·{" "}
                            {approval.status}
                          </div>
                        </div>
                        {canManage && approval.status === "PENDING" && (
                          <div className="flex gap-2">
                            <button
                              onClick={() =>
                                void reviewApproval(approval.id, "APPROVED")
                              }
                              className="rounded-lg border border-success-border bg-success-soft px-3 py-2 text-xs font-medium text-success"
                            >
                              Approve
                            </button>
                            <button
                              onClick={() =>
                                void reviewApproval(approval.id, "REJECTED")
                              }
                              className="rounded-lg border border-danger-border px-3 py-2 text-xs font-medium text-danger"
                            >
                              Reject
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
              {tab === "activity" && (
                <div className="mt-5 divide-y divide-[#eee9e4]">
                  {overview.events.length === 0 ? (
                    <Empty text="Workspace activity will appear here." />
                  ) : (
                    overview.events.map((event) => (
                      <div key={event.id} className="py-3">
                        <div className="text-sm font-medium">
                          {event.action.replaceAll(".", " ")}
                        </div>
                        <div className="mt-1 text-xs text-subtle">
                          {event.actor?.name ?? "System"} ·{" "}
                          {new Date(event.createdAt).toLocaleString()}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
    </DashboardShell>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="rounded-lg border border-dashed border-border-strong p-8 text-center text-sm text-secondary">
      {text}
    </div>
  );
}
