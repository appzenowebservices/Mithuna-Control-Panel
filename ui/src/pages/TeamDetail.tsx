import { Link, useParams, Navigate, useNavigate } from "@/lib/router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useCompany } from "@/context/CompanyContext";
import { teamsApi } from "@/api/teams";
import { agentsApi } from "@/api/agents";
import { companySkillsApi } from "@/api/companySkills";
import { queryKeys } from "@/lib/queryKeys";
import { PageSkeleton } from "@/components/PageSkeleton";
import { EmptyState } from "@/components/EmptyState";
import { useBreadcrumbs } from "@/context/BreadcrumbContext";
import { useToastActions } from "@/context/ToastContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDate } from "@/lib/utils";
import {
  ArrowRight,
  Bot,
  Calendar,
  Edit3,
  FileText,
  FolderKanban,
  Palette,
  Sparkles,
  Trash2,
  User,
  UserPlus,
  Users,
} from "lucide-react";
import type { Team, TeamMembershipRole, TeamSkillEntry } from "@paperclipai/shared";
import { useMemo, useState, useEffect } from "react";
import { GlassCard, MetaPill } from "@/components/design-system";
import { AgentAvatar } from "@/components/AgentAvatar";
import { AgentIcon } from "@/components/AgentIconPicker";

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-border/70 bg-background/50 px-3 py-2 text-center">
      <p className="text-xl font-black tabular-nums leading-none">{value}</p>
      <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
        {label}
      </p>
    </div>
  );
}

export function TeamDetail() {
  const { selectedCompanyId } = useCompany();
  const { teamId } = useParams<{ teamId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { pushToast } = useToastActions();
  const { setBreadcrumbs } = useBreadcrumbs();

  const { data: team, isLoading } = useQuery({
    queryKey: queryKeys.teams.detail(selectedCompanyId!, teamId!),
    queryFn: () => teamsApi.get(teamId!, selectedCompanyId!),
    enabled: !!selectedCompanyId && !!teamId,
  });

  const { data: teamAgents } = useQuery({
    queryKey: queryKeys.teams.agents(selectedCompanyId!, teamId!),
    queryFn: () => teamsApi.listAgents(selectedCompanyId!, teamId!),
    enabled: !!selectedCompanyId && !!teamId,
  });

  const { data: teamMembers = [] } = useQuery({
    queryKey: ["teams", teamId!, "members", selectedCompanyId!],
    queryFn: () => teamsApi.listMembers(selectedCompanyId!, teamId!),
    enabled: !!selectedCompanyId && !!teamId,
  });

  const { data: companyAgents = [] } = useQuery({
    queryKey: queryKeys.agents.list(selectedCompanyId!),
    queryFn: () => agentsApi.list(selectedCompanyId!),
    enabled: !!selectedCompanyId,
  });

  const { data: teamProjects = [] } = useQuery({
    queryKey: ["teams", teamId!, "projects", selectedCompanyId!],
    queryFn: () => teamsApi.listProjects(selectedCompanyId!, teamId!),
    enabled: !!selectedCompanyId && !!teamId,
  });

  const { data: teamSkills = [] } = useQuery({
    queryKey: ["teams", teamId!, "skills", selectedCompanyId!],
    queryFn: () => teamsApi.listSkills(selectedCompanyId!, teamId!),
    enabled: !!selectedCompanyId && !!teamId,
  });

  const { data: availableCompanySkills = [] } = useQuery({
    queryKey: queryKeys.companySkills.list(selectedCompanyId!),
    queryFn: () => companySkillsApi.list(selectedCompanyId!),
    enabled: !!selectedCompanyId,
  });

  const leadAgent = teamAgents?.find((agent) => agent.id === team?.leadAgentId);
  const selectedSkillKeys = useMemo(
    () => new Set(teamSkills.map((entry: TeamSkillEntry) => entry.skill.key)),
    [teamSkills],
  );

  const [editing, setEditing] = useState(false);
  const [activeTab, setActiveTab] = useState("agents");
  const [name, setName] = useState(team?.name ?? "");
  const [description, setDescription] = useState(team?.description ?? "");
  const [leadAgentId, setLeadAgentId] = useState(team?.leadAgentId ?? null);
  const [color, setColor] = useState(team?.color ?? "");
  const [metadata, setMetadata] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [memberEmail, setMemberEmail] = useState("");
  const [memberRole, setMemberRole] = useState<TeamMembershipRole>("member");
  const [memberAgentId, setMemberAgentId] = useState("");
  const [memberError, setMemberError] = useState<string | null>(null);

  useEffect(() => {
    if (team) {
      setName(team.name);
      setDescription(team.description ?? "");
      setLeadAgentId(team.leadAgentId ?? null);
      setColor(team.color ?? "");
      setMetadata(team.metadata ? JSON.stringify(team.metadata, null, 2) : "");
    }
  }, [team]);

  const updateTeam = useMutation({
    mutationFn: (data: Partial<Team> & { metadata?: Record<string, unknown> | null }) =>
      teamsApi.update(teamId!, selectedCompanyId!, data),
    onMutate: () => setSaving(true),
    onSuccess: () => {
      setEditing(false);
      setSaving(false);
      pushToast({ title: "Team updated", tone: "success" });
      queryClient.invalidateQueries({
        queryKey: queryKeys.teams.detail(selectedCompanyId!, teamId!),
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.teams.list(selectedCompanyId!) });
    },
    onError: (err) => {
      setSaving(false);
      pushToast({ title: err.message, tone: "error" });
    },
  });

  const deleteTeam = useMutation({
    mutationFn: () => teamsApi.delete(teamId!, selectedCompanyId!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.teams.list(selectedCompanyId!) });
      navigate("/teams", { replace: true });
    },
  });

  const assignTeamSkills = useMutation({
    mutationFn: (desiredSkills: Array<string | { key: string; versionId?: string | null }>) =>
      teamsApi.assignSkills(selectedCompanyId!, teamId!, desiredSkills),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["teams", teamId!, "skills", selectedCompanyId!] });
      pushToast({ title: "Team skills updated", tone: "success" });
    },
    onError: (err: Error) => pushToast({ title: err.message, tone: "error" }),
  });

  const toggleTeamSkill = (skillKey: string) => {
    if (!selectedCompanyId || !teamId) return;
    const nextKeys = new Set<string>(selectedSkillKeys);
    if (nextKeys.has(skillKey)) nextKeys.delete(skillKey);
    else nextKeys.add(skillKey);
    assignTeamSkills.mutate(Array.from(nextKeys));
  };

  const addMember = useMutation({
    mutationFn: () =>
      teamsApi.addMember(selectedCompanyId!, teamId!, {
        email: memberEmail.trim(),
        membershipRole: memberRole,
        agentIds: memberAgentId ? [memberAgentId] : [],
      }),
    onSuccess: (member) => {
      setMemberEmail("");
      setMemberAgentId("");
      setMemberRole("member");
      setMemberError(null);
      queryClient.invalidateQueries({ queryKey: ["teams", teamId!, "members", selectedCompanyId!] });
      pushToast({
        title: `${member.name} added — team, projects, and agents assigned`,
        tone: "success",
      });
    },
    onError: (err: Error) => setMemberError(err.message),
  });

  const removeMember = useMutation({
    mutationFn: (userId: string) => teamsApi.removeMember(selectedCompanyId!, teamId!, userId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["teams", teamId!, "members", selectedCompanyId!] });
      pushToast({ title: "Team member removed", tone: "success" });
    },
    onError: (err: Error) => setMemberError(err.message),
  });

  useEffect(() => {
    setBreadcrumbs([{ label: "Teams", href: "/teams" }, { label: team?.name ?? "Team" }]);
  }, [team?.name, setBreadcrumbs]);

  if (!selectedCompanyId) {
    return <EmptyState icon={Users} message="Select a company to view teams." />;
  }

  if (isLoading) return <PageSkeleton variant="detail" />;
  if (!team) return <Navigate to="/teams" replace />;

  const accent = team.color || "#c2410c";
  const agentCount = teamAgents?.length ?? 0;

  return (
    <div className="max-w-6xl space-y-5 pb-14">
      {/* Identity header */}
      <GlassCard className="relative overflow-hidden p-5">
        <span
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-1.5"
          style={{ background: accent }}
        />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-4">
            <span
              className="flex size-14 shrink-0 items-center justify-center rounded-2xl border text-white shadow-sm"
              style={{ background: accent, borderColor: accent }}
            >
              <Users className="size-6" />
            </span>
            <div className="min-w-0">
              {editing ? (
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="max-w-md text-xl font-bold"
                  placeholder="Team name"
                  autoFocus
                />
              ) : (
                <h1 className="truncate text-2xl font-black tracking-tight">{team.name}</h1>
              )}
              <p className="mt-1 line-clamp-2 max-w-2xl text-sm text-muted-foreground">
                {team.description || "No description yet."}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <MetaPill>
                  {leadAgent ? (
                    <AgentIcon icon={leadAgent.icon} className="mr-1 h-3.5 w-3.5 rounded-full" />
                  ) : (
                    <User className="mr-1 h-3 w-3" />
                  )}
                  Lead: {leadAgent?.name ?? (team.leadAgentId ? "assigned" : "none")}
                </MetaPill>
                <MetaPill>
                  <Calendar className="mr-1 h-3 w-3" />
                  {formatDate(team.createdAt)}
                </MetaPill>
                <MetaPill>
                  <span
                    className="mr-1 inline-block h-2.5 w-2.5 rounded-full border border-border"
                    style={{ background: accent }}
                  />
                  {accent}
                </MetaPill>
              </div>
            </div>
          </div>

          <div className="flex flex-col items-end gap-3">
            <div className="flex gap-2">
              {editing ? (
                <>
                  <Button variant="ghost" size="sm" onClick={() => setEditing(false)} disabled={saving}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      const parsedMetadata = metadata.trim()
                        ? (() => {
                            try {
                              return JSON.parse(metadata);
                            } catch {
                              pushToast({ title: "Invalid JSON in metadata", tone: "error" });
                              return null;
                            }
                          })()
                        : null;
                      if (parsedMetadata === null && metadata.trim()) return;
                      updateTeam.mutate({
                        name,
                        description: description || null,
                        leadAgentId: leadAgentId || null,
                        color: color || null,
                        metadata: parsedMetadata,
                      });
                    }}
                    disabled={saving || !name.trim()}
                  >
                    {saving ? "Saving…" : "Save"}
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                    <Edit3 className="h-4 w-4" />
                    Edit
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      if (window.confirm(`Delete team “${team.name}”?`)) deleteTeam.mutate();
                    }}
                    className="cursor-pointer text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </>
              )}
            </div>
            <div className="grid grid-cols-4 gap-2">
              <Stat label="Agents" value={agentCount} />
              <Stat label="Humans" value={teamMembers.length} />
              <Stat label="Projects" value={teamProjects.length} />
              <Stat label="Skills" value={teamSkills.length} />
            </div>
          </div>
        </div>
      </GlassCard>

      {editing ? (
        <GlassCard className="grid gap-4 p-5 md:grid-cols-2">
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="description">Description</Label>
            <Textarea
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Team description (optional)"
              rows={2}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="leadAgentId">Lead agent</Label>
            <select
              id="leadAgentId"
              value={leadAgentId ?? ""}
              onChange={(e) => setLeadAgentId(e.target.value || null)}
              className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm outline-none focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">No lead agent</option>
              {companyAgents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                  {agent.title ? ` — ${agent.title}` : ""} ({agent.role})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="color">Color</Label>
            <div className="flex gap-2">
              <Input id="color" value={color} onChange={(e) => setColor(e.target.value)} placeholder="#7c3aed" />
              <Input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="w-12 border border-border/60 p-1"
              />
            </div>
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="metadata">Metadata (JSON)</Label>
            <Textarea
              id="metadata"
              value={metadata}
              onChange={(e) => setMetadata(e.target.value)}
              placeholder='{"key": "value"}'
              rows={4}
              className="font-mono text-xs"
            />
          </div>
        </GlassCard>
      ) : (
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <TabsList className="h-10 w-full justify-start gap-1 overflow-x-auto rounded-xl border border-border/70 bg-muted/40 p-1">
            <TabsTrigger value="agents" className="gap-1.5">
              <Bot className="h-3.5 w-3.5" /> Agents <span className="tabular-nums">({agentCount})</span>
            </TabsTrigger>
            <TabsTrigger value="humans" className="gap-1.5">
              <Users className="h-3.5 w-3.5" /> Humans <span className="tabular-nums">({teamMembers.length})</span>
            </TabsTrigger>
            <TabsTrigger value="projects" className="gap-1.5">
              <FolderKanban className="h-3.5 w-3.5" /> Projects <span className="tabular-nums">({teamProjects.length})</span>
            </TabsTrigger>
            <TabsTrigger value="skills" className="gap-1.5">
              <Sparkles className="h-3.5 w-3.5" /> Skills <span className="tabular-nums">({teamSkills.length})</span>
            </TabsTrigger>
            <TabsTrigger value="settings" className="gap-1.5">
              <FileText className="h-3.5 w-3.5" /> Details
            </TabsTrigger>
          </TabsList>

          <TabsContent value="agents" className="mt-0">
            <GlassCard className="p-5">
              {agentCount > 0 ? (
                <div className="grid gap-2 md:grid-cols-2">
                  {teamAgents?.map((agent) => (
                    <Link
                      key={agent.id}
                      to={`/agents/${agent.id}`}
                      className="group flex items-center justify-between gap-3 rounded-2xl border border-border/70 bg-background/50 px-4 py-3 no-underline transition-colors hover:border-primary/40 hover:bg-muted/40"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <AgentAvatar name={agent.name} icon={agent.icon} size="md" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-semibold text-foreground">{agent.name}</span>
                            {agent.id === team.leadAgentId ? <MetaPill>Lead</MetaPill> : null}
                          </div>
                          <div className="truncate text-xs text-muted-foreground">
                            {agent.role}
                            {agent.title ? ` — ${agent.title}` : ""}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <MetaPill>{agent.status}</MetaPill>
                        <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="py-8 text-center">
                  <p className="text-sm font-semibold">No agents in this team yet.</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Hire an agent and assign it to this team to start the zone.
                  </p>
                  <Button asChild size="sm" className="mt-3">
                    <Link to="/agents/new">Hire an agent</Link>
                  </Button>
                </div>
              )}
            </GlassCard>
          </TabsContent>

          <TabsContent value="humans" className="mt-0">
            <GlassCard className="p-5">
              {teamMembers.length > 0 ? (
                <div className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-background/50">
                  {teamMembers.map((member) => (
                    <div key={member.userId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-semibold">{member.name}</span>
                          <MetaPill>{member.role}</MetaPill>
                        </div>
                        <div className="truncate text-xs text-muted-foreground">{member.email}</div>
                        {member.agents.length > 0 ? (
                          <div className="mt-1 text-xs text-muted-foreground">
                            Operating: {member.agents.map((agent) => agent.name).join(", ")}
                          </div>
                        ) : null}
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-muted-foreground hover:text-destructive"
                        disabled={removeMember.isPending}
                        onClick={() => removeMember.mutate(member.userId)}
                        title="Remove from team"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No humans assigned to this team yet. Add one below.
                </p>
              )}

              <div className="mt-4 rounded-2xl border border-border/70 bg-background/50 p-4">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <UserPlus className="h-4 w-4 text-muted-foreground" />
                  Add a human to this team
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Input
                    type="email"
                    value={memberEmail}
                    onChange={(event) => {
                      setMemberEmail(event.target.value);
                      setMemberError(null);
                    }}
                    placeholder="name@company.com"
                    aria-label="Member email"
                    className="min-w-[220px] flex-1"
                    disabled={addMember.isPending}
                  />
                  <select
                    value={memberRole}
                    onChange={(event) => setMemberRole(event.target.value as TeamMembershipRole)}
                    aria-label="Team role"
                    className="h-10 rounded-xl border border-border bg-card px-3 text-sm"
                    disabled={addMember.isPending}
                  >
                    <option value="member">Member</option>
                    <option value="lead">Lead</option>
                    <option value="viewer">Viewer</option>
                  </select>
                  <select
                    value={memberAgentId}
                    onChange={(event) => setMemberAgentId(event.target.value)}
                    aria-label="Agent to operate"
                    className="h-10 max-w-[220px] rounded-xl border border-border bg-card px-3 text-sm"
                    disabled={addMember.isPending}
                  >
                    <option value="">All team agents</option>
                    {(teamAgents ?? []).map((agent: { id: string; name: string }) => (
                      <option key={agent.id} value={agent.id}>
                        {agent.name}
                      </option>
                    ))}
                  </select>
                  <Button
                    onClick={() => addMember.mutate()}
                    disabled={addMember.isPending || !memberEmail.trim()}
                  >
                    {addMember.isPending ? "Adding…" : "Add member & send invite"}
                  </Button>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Adding a member assigns this team&apos;s projects and agents, then sends the Patra
                  invite email to their address.
                </p>
                {memberError ? (
                  <p role="alert" className="mt-2 text-xs text-destructive">
                    {memberError}
                  </p>
                ) : null}
              </div>
            </GlassCard>
          </TabsContent>

          <TabsContent value="projects" className="mt-0">
            <GlassCard className="p-5">
              {teamProjects.length > 0 ? (
                <div className="grid gap-3 md:grid-cols-2">
                  {teamProjects.map(
                    (project: { id: string; name: string; description: string | null; status: string }) => (
                      <Link
                        key={project.id}
                        to={`/projects/${project.id}`}
                        className="rounded-2xl border border-border/70 bg-background/50 p-4 no-underline transition-colors hover:border-primary/40 hover:bg-muted/40"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground">{project.name}</span>
                          <MetaPill className="shrink-0">{project.status}</MetaPill>
                        </div>
                        {project.description ? (
                          <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">
                            {project.description}
                          </p>
                        ) : null}
                      </Link>
                    ),
                  )}
                </div>
              ) : (
                <div className="py-6 text-center">
                  <p className="text-sm font-semibold text-foreground">No project assigned to this team.</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Create a project and assign it to {team.name} so this team has work to own.
                  </p>
                  <Button asChild size="sm" className="mt-3">
                    <Link to="/projects">Create a project</Link>
                  </Button>
                </div>
              )}
            </GlassCard>
          </TabsContent>

          <TabsContent value="skills" className="mt-0">
            <GlassCard className="p-5">
              {availableCompanySkills.length > 0 ? (
                <div className="grid gap-2 md:grid-cols-2">
                  {availableCompanySkills.map((skill) => (
                    <label
                      key={skill.id}
                      className="flex cursor-pointer items-start justify-between gap-3 rounded-2xl border border-border/70 bg-background/50 p-3 transition-colors hover:border-primary/30"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-foreground">{skill.name}</div>
                        {skill.description ? (
                          <div className="line-clamp-2 text-xs text-muted-foreground">
                            {skill.description}
                          </div>
                        ) : null}
                      </div>
                      <input
                        type="checkbox"
                        checked={selectedSkillKeys.has(skill.key)}
                        onChange={() => toggleTeamSkill(skill.key)}
                        disabled={assignTeamSkills.isPending}
                        className="mt-1 h-4 w-4 shrink-0"
                      />
                    </label>
                  ))}
                </div>
              ) : (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  No company skills available.
                </p>
              )}
            </GlassCard>
          </TabsContent>

          <TabsContent value="settings" className="mt-0">
            <div className="grid gap-4 md:grid-cols-2">
              <GlassCard className="p-5">
                <h3 className="text-sm font-bold">Information</h3>
                <dl className="mt-3 space-y-2 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Team ID</dt>
                    <dd className="truncate font-mono text-xs">{team.id}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Company ID</dt>
                    <dd className="truncate font-mono text-xs">{team.companyId}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Created</dt>
                    <dd>{formatDate(team.createdAt)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Updated</dt>
                    <dd>{formatDate(team.updatedAt)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">Color</dt>
                    <dd className="flex items-center gap-2">
                      <span
                        className="h-4 w-4 rounded-full border border-border"
                        style={{ backgroundColor: accent }}
                      />
                      <span className="font-mono text-xs">{accent}</span>
                    </dd>
                  </div>
                </dl>
              </GlassCard>
              <GlassCard className="p-5">
                <h3 className="text-sm font-bold">Metadata</h3>
                {team.metadata && Object.keys(team.metadata).length > 0 ? (
                  <pre className="mt-3 max-h-64 overflow-auto rounded-xl border border-border/60 bg-background/50 p-3 text-xs font-mono">
                    {JSON.stringify(team.metadata, null, 2)}
                  </pre>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground">No metadata</p>
                )}
              </GlassCard>
            </div>
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
