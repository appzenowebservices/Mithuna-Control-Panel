import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  HUMAN_COMPANY_MEMBERSHIP_ROLE_LABELS,
  type Agent,
} from "@paperclipai/shared";
import { Clock3, Pencil, Search, Shield, Trash2, UserRound, Users } from "lucide-react";
import { accessApi, type CompanyMember } from "@/api/access";
import { agentsApi } from "@/api/agents";
import { ApiError } from "@/api/client";
import { issuesApi } from "@/api/issues";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { useBreadcrumbs } from "@/context/BreadcrumbContext";
import { useCompany } from "@/context/CompanyContext";
import { useToast } from "@/context/ToastContext";
import { Link, Navigate } from "@/lib/router";
import { queryKeys } from "@/lib/queryKeys";
import { cn } from "@/lib/utils";
import { usePluginSlots } from "@/plugins/slots";

const reassignmentIssueStatuses = "backlog,todo,in_progress,in_review,blocked,failed,timed_out";
type EditableMemberStatus = "pending" | "active" | "suspended";

export function CompanyAccess() {
  const { selectedCompany, selectedCompanyId } = useCompany();
  const { setBreadcrumbs } = useBreadcrumbs();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null);
  const [reassignmentTarget, setReassignmentTarget] = useState<string>("__unassigned");
  const [draftRole, setDraftRole] = useState<CompanyMember["membershipRole"]>(null);
  const [draftStatus, setDraftStatus] = useState<EditableMemberStatus>("active");
  const [search, setSearch] = useState("");

  useEffect(() => {
    setBreadcrumbs([
      { label: selectedCompany?.name ?? "Company", href: "/dashboard" },
      { label: "Settings", href: "/company/settings" },
      { label: "Members" },
    ]);
  }, [selectedCompany?.name, setBreadcrumbs]);

  const membersQuery = useQuery({
    queryKey: queryKeys.access.companyMembers(selectedCompanyId ?? ""),
    queryFn: () => accessApi.listMembers(selectedCompanyId!),
    enabled: !!selectedCompanyId,
    retry: false,
  });

  const agentsQuery = useQuery({
    queryKey: queryKeys.agents.list(selectedCompanyId ?? ""),
    queryFn: () => agentsApi.list(selectedCompanyId!),
    enabled: !!selectedCompanyId,
  });

  const joinRequestsQuery = useQuery({
    queryKey: queryKeys.access.joinRequests(selectedCompanyId ?? "", "pending_approval"),
    queryFn: () => accessApi.listJoinRequests(selectedCompanyId!, "pending_approval"),
    enabled: !!selectedCompanyId && !!membersQuery.data?.access.canApproveJoinRequests,
  });

  const refreshAccessData = async () => {
    if (!selectedCompanyId) return;
    await queryClient.invalidateQueries({ queryKey: queryKeys.access.companyMembers(selectedCompanyId) });
    await queryClient.invalidateQueries({ queryKey: queryKeys.access.companyUserDirectory(selectedCompanyId) });
    await queryClient.invalidateQueries({ queryKey: queryKeys.access.joinRequests(selectedCompanyId, "pending_approval") });
  };

  const updateMemberMutation = useMutation({
    mutationFn: async (input: { memberId: string; membershipRole: CompanyMember["membershipRole"]; status: EditableMemberStatus }) => {
      return accessApi.updateMember(selectedCompanyId!, input.memberId, {
        membershipRole: input.membershipRole,
        status: input.status,
      });
    },
    onSuccess: async () => {
      setEditingMemberId(null);
      await refreshAccessData();
      pushToast({
        title: "Member updated",
        tone: "success",
      });
    },
    onError: (error) => {
      pushToast({
        title: "Failed to update member",
        body: error instanceof Error ? error.message : "Unknown error",
        tone: "error",
      });
    },
  });

  const approveJoinRequestMutation = useMutation({
    mutationFn: (requestId: string) => accessApi.approveJoinRequest(selectedCompanyId!, requestId),
    onSuccess: async () => {
      await refreshAccessData();
      pushToast({
        title: "Join request approved",
        tone: "success",
      });
    },
    onError: (error) => {
      pushToast({
        title: "Failed to approve join request",
        body: error instanceof Error ? error.message : "Unknown error",
        tone: "error",
      });
    },
  });

  const rejectJoinRequestMutation = useMutation({
    mutationFn: (requestId: string) => accessApi.rejectJoinRequest(selectedCompanyId!, requestId),
    onSuccess: async () => {
      await refreshAccessData();
      pushToast({
        title: "Join request rejected",
        tone: "success",
      });
    },
    onError: (error) => {
      pushToast({
        title: "Failed to reject join request",
        body: error instanceof Error ? error.message : "Unknown error",
        tone: "error",
      });
    },
  });

  const editingMember = useMemo(
    () => membersQuery.data?.members.find((member) => member.id === editingMemberId) ?? null,
    [editingMemberId, membersQuery.data?.members],
  );
  const removingMember = useMemo(
    () => membersQuery.data?.members.find((member) => member.id === removingMemberId) ?? null,
    [removingMemberId, membersQuery.data?.members],
  );

  const assignedIssuesQuery = useQuery({
    queryKey: ["access", "member-assigned-issues", selectedCompanyId ?? "", removingMember?.principalId ?? ""],
    queryFn: () =>
      issuesApi.list(selectedCompanyId!, {
        assigneeUserId: removingMember!.principalId,
        status: reassignmentIssueStatuses,
      }),
    enabled: !!selectedCompanyId && !!removingMember,
  });

  const archiveMemberMutation = useMutation({
    mutationFn: async (input: { memberId: string; target: string }) => {
      const reassignment =
        input.target.startsWith("agent:")
          ? { assigneeAgentId: input.target.slice("agent:".length), assigneeUserId: null }
          : input.target.startsWith("user:")
            ? { assigneeAgentId: null, assigneeUserId: input.target.slice("user:".length) }
            : null;
      return accessApi.archiveMember(selectedCompanyId!, input.memberId, { reassignment });
    },
    onSuccess: async (result) => {
      setRemovingMemberId(null);
      setReassignmentTarget("__unassigned");
      await refreshAccessData();
      if (selectedCompanyId) {
        await queryClient.invalidateQueries({ queryKey: queryKeys.issues.list(selectedCompanyId) });
        await queryClient.invalidateQueries({ queryKey: queryKeys.issues.listAssignedToMe(selectedCompanyId) });
        await queryClient.invalidateQueries({ queryKey: queryKeys.issues.listTouchedByMe(selectedCompanyId) });
      }
      pushToast({
        title: "Member removed",
        body:
          result.reassignedIssueCount > 0
            ? `${result.reassignedIssueCount} assigned task${result.reassignedIssueCount === 1 ? "" : "s"} cleaned up.`
            : undefined,
        tone: "success",
      });
    },
    onError: (error) => {
      pushToast({
        title: "Failed to remove member",
        body: error instanceof Error ? error.message : "Unknown error",
        tone: "error",
      });
    },
  });

  useEffect(() => {
    if (!editingMember) return;
    setDraftRole(editingMember.membershipRole);
    setDraftStatus(isEditableMemberStatus(editingMember.status) ? editingMember.status : "suspended");
  }, [editingMember]);

  useEffect(() => {
    if (!removingMember) return;
    setReassignmentTarget("__unassigned");
  }, [removingMember]);

  if (!selectedCompanyId) {
    return <div className="text-sm text-muted-foreground">Select a company to manage access.</div>;
  }

  if (membersQuery.isLoading) {
    return <div className="text-sm text-muted-foreground">Loading company access…</div>;
  }

  if (membersQuery.error) {
    if (membersQuery.error instanceof ApiError && membersQuery.error.status === 403) {
      return (
        <div className="mx-auto flex max-w-xl flex-col items-start gap-3 py-10">
          <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-muted/50 text-muted-foreground">
            <Shield className="size-5" />
          </div>
          <h1 className="text-lg font-semibold">Owner or admin access required</h1>
          <p className="text-sm text-muted-foreground">
            Company members can work on tasks and agents, but only a company owner or admin
            can view and manage the member list.
          </p>
          <p className="text-sm text-muted-foreground">
            Ask a company owner to upgrade your role if you need to invite people or manage
            access.
          </p>
          <Link
            to="/company/settings"
            className="mt-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            Back to company settings
          </Link>
        </div>
      );
    }
    const message =
      membersQuery.error instanceof Error
        ? membersQuery.error.message
        : "Failed to load company members.";
    return <div className="text-sm text-destructive">{message}</div>;
  }

  const members = membersQuery.data?.members ?? [];
  const access = membersQuery.data?.access;
  const pendingHumanJoinRequests =
    joinRequestsQuery.data?.filter((request) => request.requestType === "human") ?? [];
  const joinRequestActionPending =
    approveJoinRequestMutation.isPending || rejectJoinRequestMutation.isPending;
  const activeReassignmentUsers = members.filter(
    (member) =>
      member.status === "active" &&
      member.principalType === "user" &&
      member.id !== removingMemberId,
  );
  const activeReassignmentAgents = (agentsQuery.data ?? []).filter(isAssignableAgent);
  const assignedIssues = assignedIssuesQuery.data ?? [];
  const activeMemberCount = members.filter((member) => member.status === "active").length;
  const needle = search.trim().toLowerCase();
  const visibleMembers = needle
    ? members.filter((member) =>
        `${member.user?.name ?? ""} ${member.user?.email ?? ""} ${member.principalId}`
          .toLowerCase()
          .includes(needle),
      )
    : members;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start gap-4">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/50 text-muted-foreground">
          <Users className="size-5" />
        </div>
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Company Members</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage the people who can work in {selectedCompany?.name}. Everyone here collaborates
            across the company by default.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full border border-border bg-card px-2.5 py-1 text-xs font-semibold text-muted-foreground">
          <span className="font-black tabular-nums text-foreground">{members.length}</span> members
        </span>
        <span className="rounded-full border border-border bg-card px-2.5 py-1 text-xs font-semibold text-muted-foreground">
          <span className="font-black tabular-nums text-foreground">{activeMemberCount}</span> active
        </span>
        <span className="rounded-full border border-border bg-card px-2.5 py-1 text-xs font-semibold text-muted-foreground">
          <span className="font-black tabular-nums text-foreground">{pendingHumanJoinRequests.length}</span> pending
        </span>
      </div>

      {access && !access.currentUserRole && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-800">
          This account can manage access here through instance-admin privileges, but it does not
          hold an active company membership.
        </div>
      )}

      {access?.canApproveJoinRequests && pendingHumanJoinRequests.length > 0 ? (
        <section className="rounded-2xl border border-border bg-card shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-5 py-3">
            <div className="flex items-center gap-2">
              <Clock3 className="size-4 text-muted-foreground" />
              <h2 className="text-sm font-semibold">Pending joins</h2>
            </div>
            <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
              {pendingHumanJoinRequests.length} pending
            </span>
          </div>
          <div className="divide-y divide-border/70">
            {pendingHumanJoinRequests.map((request) => (
              <PendingJoinRequestCard
                key={request.id}
                avatarImage={request.requesterUser?.image}
                title={
                  request.requesterUser?.name ||
                  request.requestEmailSnapshot ||
                  request.requestingUserId ||
                  "Unknown human requester"
                }
                subtitle={
                  request.requesterUser?.email ||
                  request.requestEmailSnapshot ||
                  request.requestingUserId ||
                  "No email available"
                }
                context={
                  request.invite
                    ? `${request.invite.allowedJoinTypes} join invite${request.invite.humanRole ? ` · default role ${request.invite.humanRole}` : ""}`
                    : "Invite metadata unavailable"
                }
                detail={`Submitted ${new Date(request.createdAt).toLocaleString()}`}
                approveLabel="Approve"
                rejectLabel="Reject"
                disabled={joinRequestActionPending}
                onApprove={() => approveJoinRequestMutation.mutate(request.id)}
                onReject={() => rejectJoinRequestMutation.mutate(request.id)}
              />
            ))}
          </div>
        </section>
      ) : null}

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Humans</h2>
            <p className="text-xs text-muted-foreground">Company memberships and status.</p>
          </div>
          <label className="relative block w-full max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              className="h-9 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm outline-none transition-colors placeholder:text-muted-foreground/70 focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search members"
            />
          </label>
        </div>

        {visibleMembers.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border px-5 py-12 text-center">
            <UserRound className="mx-auto size-5 text-muted-foreground" />
            <p className="mt-2 text-sm font-medium">
              {members.length === 0 ? "No members yet" : "No members match that search"}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {members.length === 0
                ? "Invite people from the Invites page or the Instance Access screen."
                : "Try a different name or email."}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            {visibleMembers.map((member) => {
              const removalReason = member.removal?.reason ?? null;
              const canArchive = member.removal?.canArchive ?? true;
              const label = member.user?.name?.trim() || member.user?.email || member.principalId;
              return (
                <div key={member.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                  <UserAvatar
                    image={member.user?.image}
                    label={label}
                    className="size-8 text-[10px]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold">{label}</span>
                      <span className={cnBadge(member.status)}>{member.status.replace("_", " ")}</span>
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {member.user?.email || member.principalId}
                      {removalReason ? <span className="ml-1.5 text-muted-foreground/80">· {removalReason}</span> : null}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full border border-border bg-background/60 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                    {member.membershipRole
                      ? HUMAN_COMPANY_MEMBERSHIP_ROLE_LABELS[member.membershipRole]
                      : "Unset"}
                  </span>
                  <div className="flex shrink-0 gap-1.5">
                    <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => setEditingMemberId(member.id)}>
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => setRemovingMemberId(member.id)}
                      disabled={!canArchive}
                      title={removalReason ?? undefined}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <Dialog open={!!editingMember} onOpenChange={(open) => !open && setEditingMemberId(null)}>
        <DialogContent className="max-w-lg gap-0 overflow-hidden rounded-2xl p-0">
          <div className="flex items-start gap-3 border-b border-border/70 px-5 py-4 pr-12">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/50 text-muted-foreground">
              <Pencil className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="text-base font-semibold">Edit member</DialogTitle>
              <DialogDescription className="mt-0.5 truncate text-xs">
                {editingMember?.user?.name || editingMember?.user?.email || editingMember?.principalId}
              </DialogDescription>
            </div>
          </div>
          {editingMember && (
            <div className="grid gap-4 px-5 py-5 sm:grid-cols-2">
              <label className="space-y-1.5 text-sm">
                <span className="text-xs font-semibold text-muted-foreground">Company role</span>
                <select
                  className="h-9 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none transition-colors focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring"
                  value={draftRole ?? ""}
                  onChange={(event) =>
                    setDraftRole((event.target.value || null) as CompanyMember["membershipRole"])
                  }
                >
                  <option value="">Unset</option>
                  {Object.entries(HUMAN_COMPANY_MEMBERSHIP_ROLE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="text-xs font-semibold text-muted-foreground">Membership status</span>
                <select
                  className="h-9 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none transition-colors focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring"
                  value={draftStatus}
                  onChange={(event) =>
                    setDraftStatus(event.target.value as EditableMemberStatus)
                  }
                >
                  <option value="active">Active</option>
                  <option value="pending">Pending</option>
                  <option value="suspended">Suspended</option>
                </select>
              </label>
            </div>
          )}
          <DialogFooter className="border-t border-border/70 bg-muted/30 px-5 py-3">
            <Button variant="outline" onClick={() => setEditingMemberId(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (!editingMember) return;
                updateMemberMutation.mutate({
                  memberId: editingMember.id,
                  membershipRole: draftRole,
                  status: draftStatus,
                });
              }}
              disabled={updateMemberMutation.isPending}
            >
              {updateMemberMutation.isPending ? "Saving…" : "Save member"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!removingMember} onOpenChange={(open) => !open && setRemovingMemberId(null)}>
        <DialogContent className="max-w-xl gap-0 overflow-hidden rounded-2xl p-0">
          <div className="flex items-start gap-3 border-b border-border/70 px-5 py-4 pr-12">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-destructive/25 bg-destructive/10 text-destructive">
              <Trash2 className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="text-base font-semibold">Remove member</DialogTitle>
              <DialogDescription className="mt-0.5 text-xs">
                Archive this person and move their active assignments before hiding them from
                assignment fields.
              </DialogDescription>
            </div>
          </div>
          {removingMember && (
            <div className="space-y-4 px-5 py-5">
              <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-background/50 px-3 py-2.5">
                <UserAvatar
                  image={removingMember.user?.image}
                  label={memberDisplayName(removingMember)}
                  className="size-8 text-[10px]"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{memberDisplayName(removingMember)}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {removingMember.user?.email || removingMember.principalId}
                  </div>
                </div>
                <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                  {assignedIssuesQuery.isLoading
                    ? "Checking…"
                    : `${assignedIssues.length} task${assignedIssues.length === 1 ? "" : "s"}`}
                </span>
              </div>

              {assignedIssues.length > 0 ? (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-muted-foreground">Task reassignment</div>
                  <select
                    className="h-9 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none transition-colors focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring"
                    value={reassignmentTarget}
                    onChange={(event) => setReassignmentTarget(event.target.value)}
                  >
                    <option value="__unassigned">Leave unassigned</option>
                    {activeReassignmentUsers.length > 0 ? (
                      <optgroup label="Humans">
                        {activeReassignmentUsers.map((member) => (
                          <option key={member.id} value={`user:${member.principalId}`}>
                            {memberDisplayName(member)}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                    {activeReassignmentAgents.length > 0 ? (
                      <optgroup label="Agents">
                        {activeReassignmentAgents.map((agent) => (
                          <option key={agent.id} value={`agent:${agent.id}`}>
                            {agent.name} ({agent.role})
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                  </select>
                  <div className="max-h-36 overflow-auto rounded-xl border border-border/70">
                    {assignedIssues.slice(0, 6).map((issue) => (
                      <div key={issue.id} className="border-b border-border/70 px-3 py-2 text-sm last:border-b-0">
                        <div className="font-medium">{issue.identifier ?? issue.id.slice(0, 8)}</div>
                        <div className="truncate text-muted-foreground">{issue.title}</div>
                      </div>
                    ))}
                    {assignedIssues.length > 6 ? (
                      <div className="px-3 py-2 text-sm text-muted-foreground">
                        {assignedIssues.length - 6} more task{assignedIssues.length - 6 === 1 ? "" : "s"}
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          )}
          <DialogFooter className="border-t border-border/70 bg-muted/30 px-5 py-3">
            <Button variant="outline" onClick={() => setRemovingMemberId(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (!removingMember) return;
                archiveMemberMutation.mutate({
                  memberId: removingMember.id,
                  target: reassignmentTarget,
                });
              }}
              disabled={archiveMemberMutation.isPending || assignedIssuesQuery.isLoading}
            >
              {archiveMemberMutation.isPending ? "Removing..." : "Remove member"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function CompanyAccessLegacyRoute() {
  const { selectedCompanyId } = useCompany();
  const { setBreadcrumbs } = useBreadcrumbs();
  const { slots, isLoading, errorMessage } = usePluginSlots({
    slotTypes: ["companySettingsPage"],
    companyId: selectedCompanyId,
    enabled: !!selectedCompanyId,
  });

  useEffect(() => {
    setBreadcrumbs([
      { label: "Settings", href: "/company/settings" },
      { label: "Access" },
    ]);
  }, [setBreadcrumbs]);

  const permissionsSlot = slots.find((slot) => slot.routePath === "permissions");
  if (permissionsSlot) {
    return <Navigate to="/company/settings/permissions" replace />;
  }

  if (isLoading) {
    return <div className="text-sm text-muted-foreground">Checking for advanced permission extensions...</div>;
  }

  return (
    <div className="max-w-2xl space-y-5">
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Shield className="h-5 w-5 text-muted-foreground" />
          <h1 className="text-lg font-semibold">Advanced Permissions</h1>
        </div>
        <p className="text-sm text-muted-foreground">
          Advanced access, scoped assignment, and explicit grant controls are provided by installed company settings extensions.
        </p>
      </div>

      <div className="space-y-4 rounded-xl border border-border px-5 py-5">
        <div className="space-y-2">
          <h2 className="text-sm font-semibold">Advanced permissions unavailable</h2>
          <p className="text-sm text-muted-foreground">
            Core Paperclip keeps enforcing company boundaries and any existing restrictive policy data, but editing advanced permissions requires an installed extension.
          </p>
          {errorMessage ? (
            <p className="text-sm text-destructive">Plugin extensions unavailable: {errorMessage}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link to="/company/settings/members">Open Members</Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/company/settings/invites">Open Invites</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}

function memberDisplayName(member: CompanyMember | null) {
  if (!member) return "this member";
  return member.user?.name?.trim() || member.user?.email || member.principalId;
}

function initials(value: string | null | undefined) {
  const text = value?.trim() || "U";
  const parts = text.split(/\s+/).filter(Boolean);
  if (parts.length > 1) return `${parts[0]?.[0] ?? ""}${parts[parts.length - 1]?.[0] ?? ""}`.toUpperCase();
  return text.slice(0, 2).toUpperCase();
}

function UserAvatar({
  image,
  label,
  className,
}: {
  image: string | null | undefined;
  label: string;
  className: string;
}) {
  if (image) {
    return (
      <img
        src={image}
        alt=""
        referrerPolicy="no-referrer"
        className={cn("shrink-0 rounded-full border border-border object-cover", className)}
      />
    );
  }
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full border border-border bg-muted/60 font-bold uppercase text-muted-foreground",
        className,
      )}
    >
      {initials(label)}
    </span>
  );
}

function cnBadge(status: CompanyMember["status"]) {
  const base =
    "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide";
  if (status === "active") return `${base} bg-emerald-500/10 text-emerald-700`;
  if (status === "suspended") return `${base} bg-destructive/10 text-destructive`;
  return `${base} bg-muted text-muted-foreground`;
}

function isAssignableAgent(agent: Agent) {
  return agent.status !== "terminated" && agent.status !== "pending_approval";
}

function isEditableMemberStatus(status: CompanyMember["status"]): status is EditableMemberStatus {
  return status === "pending" || status === "active" || status === "suspended";
}

function PendingJoinRequestCard({
  avatarImage,
  title,
  subtitle,
  context,
  detail,
  detailSecondary,
  approveLabel,
  rejectLabel,
  disabled,
  onApprove,
  onReject,
}: {
  avatarImage?: string | null;
  title: string;
  subtitle: string;
  context: string;
  detail: string;
  detailSecondary?: string;
  approveLabel: string;
  rejectLabel: string;
  disabled: boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-5 py-3">
      <UserAvatar image={avatarImage} label={title} className="size-8 text-[10px]" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="truncate text-sm font-semibold">{title}</div>
        <div className="truncate text-xs text-muted-foreground">{subtitle}</div>
        <div className="truncate text-[11px] text-muted-foreground">
          {context} · {detail}
          {detailSecondary ? ` · ${detailSecondary}` : ""}
        </div>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button type="button" size="sm" variant="outline" onClick={onReject} disabled={disabled}>
          {rejectLabel}
        </Button>
        <Button type="button" size="sm" onClick={onApprove} disabled={disabled}>
          {approveLabel}
        </Button>
      </div>
    </div>
  );
}
