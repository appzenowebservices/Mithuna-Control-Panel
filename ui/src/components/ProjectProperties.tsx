import { useState } from "react";
import { Link } from "@/lib/router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Project } from "@paperclipai/shared";
import { StatusBadge } from "./StatusBadge";
import { AgentAvatar } from "./AgentAvatar";
import { cn, formatDate, projectUrl } from "../lib/utils";
import { environmentsApi } from "../api/environments";
import { goalsApi } from "../api/goals";
import { instanceSettingsApi } from "../api/instanceSettings";
import { projectsApi } from "../api/projects";
import { secretsApi } from "../api/secrets";
import { agentsApi } from "../api/agents";
import { teamsApi } from "../api/teams";
import { useCompany } from "../context/CompanyContext";
import { queryKeys } from "../lib/queryKeys";
import { statusBadge, statusBadgeDefault } from "../lib/status-colors";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Check,
  ExternalLink,
  FolderKanban,
  FolderOpen,
  Github,
  GitBranch,
  KeyRound,
  Loader2,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { ChoosePathButton } from "./PathInstructionsModal";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { DraftInput } from "./agent-config-primitives";
import { InlineEditor } from "./InlineEditor";
import { EnvVarEditor } from "./EnvVarEditor";
import { GlassCard, IconChip } from "./design-system";

function accentTint(accent: string, percent: number, base = "#ffffff") {
  return `color-mix(in srgb, ${accent} ${percent}%, ${base})`;
}

const PROJECT_STATUSES = [
  { value: "backlog", label: "Backlog" },
  { value: "planned", label: "Planned" },
  { value: "in_progress", label: "In Progress" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

interface ProjectPropertiesProps {
  project: Project;
  onUpdate?: (data: Record<string, unknown>) => void;
  onFieldUpdate?: (field: ProjectConfigFieldKey, data: Record<string, unknown>) => void;
  getFieldSaveState?: (field: ProjectConfigFieldKey) => ProjectFieldSaveState;
  onArchive?: (archived: boolean) => void;
  archivePending?: boolean;
}

export type ProjectFieldSaveState = "idle" | "saving" | "saved" | "error";
export type ProjectConfigFieldKey =
  | "name"
  | "description"
  | "status"
  | "team"
  | "lead"
  | "goals"
  | "env"
  | "execution_workspace_enabled"
  | "execution_workspace_default_mode"
  | "execution_workspace_environment"
  | "execution_workspace_base_ref"
  | "execution_workspace_branch_template"
  | "execution_workspace_worktree_parent_dir"
  | "execution_workspace_provision_command"
  | "execution_workspace_teardown_command";

function SaveIndicator({ state }: { state: ProjectFieldSaveState }) {
  if (state === "saving") {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" />
        Saving
      </span>
    );
  }
  if (state === "saved") {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-green-600 dark:text-green-400">
        <Check className="h-3 w-3" />
        Saved
      </span>
    );
  }
  if (state === "error") {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-destructive">
        <AlertCircle className="h-3 w-3" />
        Failed
      </span>
    );
  }
  return null;
}

function FieldLabel({
  label,
  state,
}: {
  label: string;
  state: ProjectFieldSaveState;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      <SaveIndicator state={state} />
    </div>
  );
}

function SectionTitle({
  icon: Icon,
  title,
  description,
  trailing,
  tone = "primary",
  accent,
}: {
  icon: React.ComponentProps<typeof IconChip>["icon"];
  title: string;
  description?: string;
  trailing?: React.ReactNode;
  tone?: "primary" | "danger";
  accent?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-2.5">
        <span
          className={cn(
            "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white shadow-sm",
            tone === "danger" && "bg-destructive text-destructive-foreground",
          )}
          style={tone === "danger" ? undefined : { backgroundColor: accent ?? "#c2410c" }}
          aria-hidden="true"
        >
          <Icon className="h-4 w-4" />
        </span>
        <div>
          <h2 className="text-lg font-black tracking-tight text-foreground">{title}</h2>
          {description ? <p className="text-xs font-medium text-muted-foreground">{description}</p> : null}
        </div>
      </div>
      {trailing}
    </div>
  );
}

function MicroLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
      {children}
    </span>
  );
}

function HeroStatCell({ label, value, accent }: { label: string; value: string; accent: string }) {
  return (
    <div
      className="flex items-center justify-between gap-2 rounded-xl border-2 px-3 py-1.5"
      style={{ backgroundColor: accentTint(accent, 10), borderColor: accentTint(accent, 28) }}
    >
      <p
        className="text-[10px] font-black uppercase tracking-widest"
        style={{ color: accentTint(accent, 70, "#000000") }}
      >
        {label}
      </p>
      <p className="truncate text-xs font-black tabular-nums text-foreground">{value}</p>
    </div>
  );
}

function ProjectStatusPicker({ status, onChange }: { status: string; onChange: (status: string) => void }) {
  const [open, setOpen] = useState(false);
  const colorClass = statusBadge[status] ?? statusBadgeDefault;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          className={cn(
            "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer hover:opacity-80 transition-opacity",
            colorClass,
          )}
        >
          {status.replace("_", " ")}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-40 p-1" align="start">
        {PROJECT_STATUSES.map((s) => (
          <Button
            key={s.value}
            variant="ghost"
            size="sm"
            className={cn("w-full justify-start gap-2 text-xs", s.value === status && "bg-accent")}
            onClick={() => {
              onChange(s.value);
              setOpen(false);
            }}
          >
            {s.label}
          </Button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

function ArchiveDangerZone({
  project,
  onArchive,
  archivePending,
}: {
  project: Project;
  onArchive: (archived: boolean) => void;
  archivePending?: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const isArchive = !project.archivedAt;
  const action = isArchive ? "Archive" : "Unarchive";

  return (
    <div className="space-y-3 rounded-2xl border-2 border-destructive/40 bg-destructive/10 px-4 py-4">
      <p className="text-sm font-semibold text-muted-foreground">
        {isArchive
          ? "Archive this project to hide it from the sidebar and project selectors."
          : "Unarchive this project to restore it in the sidebar and project selectors."}
      </p>
      {archivePending ? (
        <Button size="sm" variant="destructive" disabled>
          <Loader2 className="h-3 w-3 animate-spin mr-1" />
          {isArchive ? "Archiving..." : "Unarchiving..."}
        </Button>
      ) : confirming ? (
        <div className="flex items-center gap-2">
          <span className="text-sm text-destructive font-medium">
            {action} &ldquo;{project.name}&rdquo;?
          </span>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => {
              setConfirming(false);
              onArchive(isArchive);
            }}
          >
            Confirm
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setConfirming(false)}
          >
            Cancel
          </Button>
        </div>
      ) : (
        <Button
          size="sm"
          variant="destructive"
          onClick={() => setConfirming(true)}
        >
          {isArchive ? (
            <><Archive className="h-3 w-3 mr-1" />{action} project</>
          ) : (
            <><ArchiveRestore className="h-3 w-3 mr-1" />{action} project</>
          )}
        </Button>
      )}
    </div>
  );
}

export function ProjectProperties({ project, onUpdate, onFieldUpdate, getFieldSaveState, onArchive, archivePending }: ProjectPropertiesProps) {
  const { selectedCompanyId } = useCompany();
  const queryClient = useQueryClient();
  const [goalOpen, setGoalOpen] = useState(false);
  const [executionWorkspaceAdvancedOpen, setExecutionWorkspaceAdvancedOpen] = useState(false);
  const [workspaceMode, setWorkspaceMode] = useState<"local" | "repo" | null>(null);
  const [workspaceCwd, setWorkspaceCwd] = useState("");
  const [workspaceRepoUrl, setWorkspaceRepoUrl] = useState("");
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const commitField = (field: ProjectConfigFieldKey, data: Record<string, unknown>) => {
    if (onFieldUpdate) {
      onFieldUpdate(field, data);
      return;
    }
    onUpdate?.(data);
  };
  const fieldState = (field: ProjectConfigFieldKey): ProjectFieldSaveState => getFieldSaveState?.(field) ?? "idle";

  const { data: allGoals } = useQuery({
    queryKey: queryKeys.goals.list(selectedCompanyId!),
    queryFn: () => goalsApi.list(selectedCompanyId!),
    enabled: !!selectedCompanyId,
  });
  const { data: teams = [] } = useQuery({
    queryKey: queryKeys.teams.list(selectedCompanyId!),
    queryFn: () => teamsApi.list(selectedCompanyId!),
    enabled: !!selectedCompanyId,
  });
  const { data: agents = [] } = useQuery({
    queryKey: queryKeys.agents.list(selectedCompanyId!),
    queryFn: () => agentsApi.list(selectedCompanyId!),
    enabled: !!selectedCompanyId,
  });
  const projectTeam = teams.find((team) => team.id === project.teamId) ?? null;
  const projectLead = agents.find((agent) => agent.id === project.leadAgentId) ?? null;
  const leadOptions = project.teamId
    ? agents.filter((agent) => agent.teamId === project.teamId)
    : agents;
  const { data: experimentalSettings } = useQuery({
    queryKey: queryKeys.instance.experimentalSettings,
    queryFn: () => instanceSettingsApi.getExperimental(),
    retry: false,
  });
  const environmentsEnabled = experimentalSettings?.enableEnvironments === true;
  const { data: availableSecrets = [] } = useQuery({
    queryKey: selectedCompanyId ? queryKeys.secrets.list(selectedCompanyId) : ["secrets", "none"],
    queryFn: () => secretsApi.list(selectedCompanyId!),
    enabled: Boolean(selectedCompanyId),
  });
  const createSecret = useMutation({
    mutationFn: (input: { name: string; value: string }) => {
      if (!selectedCompanyId) throw new Error("Select a company to create secrets");
      return secretsApi.create(selectedCompanyId, input);
    },
    onSuccess: () => {
      if (!selectedCompanyId) return;
      queryClient.invalidateQueries({ queryKey: queryKeys.secrets.list(selectedCompanyId) });
    },
  });
  const { data: environments } = useQuery({
    queryKey: queryKeys.environments.list(selectedCompanyId!),
    queryFn: () => environmentsApi.list(selectedCompanyId!),
    enabled: !!selectedCompanyId && environmentsEnabled,
  });

  const linkedGoalIds = project.goalIds.length > 0
    ? project.goalIds
    : project.goalId
      ? [project.goalId]
      : [];

  const linkedGoals = project.goals.length > 0
    ? project.goals
    : linkedGoalIds.map((id) => ({
        id,
        title: allGoals?.find((g) => g.id === id)?.title ?? id.slice(0, 8),
      }));

  const availableGoals = (allGoals ?? []).filter((g) => !linkedGoalIds.includes(g.id));
  const workspaces = project.workspaces ?? [];
  const codebase = project.codebase;
  const primaryCodebaseWorkspace = project.primaryWorkspace ?? null;
  const hasAdditionalLegacyWorkspaces = workspaces.some((workspace) => workspace.id !== primaryCodebaseWorkspace?.id);
  const executionWorkspacePolicy = project.executionWorkspacePolicy ?? null;
  const executionWorkspacesEnabled = executionWorkspacePolicy?.enabled === true;
  const isolatedWorkspacesEnabled = experimentalSettings?.enableIsolatedWorkspaces === true;
  const executionWorkspaceDefaultMode =
    executionWorkspacePolicy?.defaultMode === "isolated_workspace" ? "isolated_workspace" : "shared_workspace";
  const executionWorkspaceEnvironmentId = executionWorkspacePolicy?.environmentId ?? "";
  const executionWorkspaceStrategy = executionWorkspacePolicy?.workspaceStrategy ?? {
    type: "git_worktree",
    baseRef: "",
    branchTemplate: "",
    worktreeParentDir: "",
  };
  const runSelectableEnvironments = (environments ?? []).filter((environment) => {
    if (environment.driver === "local" || environment.driver === "ssh") return true;
    if (environment.driver !== "sandbox") return false;
    const provider = typeof environment.config?.provider === "string" ? environment.config.provider : null;
    return provider !== null && provider !== "fake";
  });
  const showExecutionWorkspaceEnvironmentControl = environmentsEnabled && runSelectableEnvironments.length > 1;

  const invalidateProject = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.projects.detail(project.id) });
    if (project.urlKey !== project.id) {
      queryClient.invalidateQueries({ queryKey: queryKeys.projects.detail(project.urlKey) });
    }
    if (selectedCompanyId) {
      queryClient.invalidateQueries({ queryKey: queryKeys.projects.list(selectedCompanyId) });
    }
  };

  const createWorkspace = useMutation({
    mutationFn: (data: Record<string, unknown>) => projectsApi.createWorkspace(project.id, data),
    onSuccess: () => {
      setWorkspaceCwd("");
      setWorkspaceRepoUrl("");
      setWorkspaceMode(null);
      setWorkspaceError(null);
      invalidateProject();
    },
  });

  const removeWorkspace = useMutation({
    mutationFn: (workspaceId: string) => projectsApi.removeWorkspace(project.id, workspaceId),
    onSuccess: () => {
      setWorkspaceCwd("");
      setWorkspaceRepoUrl("");
      setWorkspaceMode(null);
      setWorkspaceError(null);
      invalidateProject();
    },
  });
  const updateWorkspace = useMutation({
    mutationFn: ({ workspaceId, data }: { workspaceId: string; data: Record<string, unknown> }) =>
      projectsApi.updateWorkspace(project.id, workspaceId, data),
    onSuccess: () => {
      setWorkspaceCwd("");
      setWorkspaceRepoUrl("");
      setWorkspaceMode(null);
      setWorkspaceError(null);
      invalidateProject();
    },
  });

  const removeGoal = (goalId: string) => {
    if (!onUpdate && !onFieldUpdate) return;
    commitField("goals", { goalIds: linkedGoalIds.filter((id) => id !== goalId) });
  };

  const addGoal = (goalId: string) => {
    if ((!onUpdate && !onFieldUpdate) || linkedGoalIds.includes(goalId)) return;
    commitField("goals", { goalIds: [...linkedGoalIds, goalId] });
    setGoalOpen(false);
  };

  const updateExecutionWorkspacePolicy = (patch: Record<string, unknown>) => {
    if (!onUpdate && !onFieldUpdate) return;
    return {
      executionWorkspacePolicy: {
        enabled: executionWorkspacesEnabled,
        defaultMode: executionWorkspaceDefaultMode,
        allowIssueOverride: executionWorkspacePolicy?.allowIssueOverride ?? true,
        ...executionWorkspacePolicy,
        ...patch,
      },
    };
  };

  const isAbsolutePath = (value: string) => value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value);

  const looksLikeRepoUrl = (value: string) => {
    try {
      const parsed = new URL(value);
      if (parsed.protocol !== "https:") return false;
      const segments = parsed.pathname.split("/").filter(Boolean);
      return segments.length >= 2;
    } catch {
      return false;
    }
  };

  const isSafeExternalUrl = (value: string | null | undefined) => {
    if (!value) return false;
    try {
      const parsed = new URL(value);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  };

  const formatRepoUrl = (value: string) => {
    try {
      const parsed = new URL(value);
      const segments = parsed.pathname.split("/").filter(Boolean);
      if (segments.length < 2) return parsed.host;
      const owner = segments[0];
      const repo = segments[1]?.replace(/\.git$/i, "");
      if (!owner || !repo) return parsed.host;
      return `${parsed.host}/${owner}/${repo}`;
    } catch {
      return value;
    }
  };

  const deriveSourceType = (cwd: string | null, repoUrl: string | null) => {
    if (repoUrl) return "git_repo";
    if (cwd) return "local_path";
    return undefined;
  };

  const persistCodebase = (patch: { cwd?: string | null; repoUrl?: string | null }) => {
    const nextCwd = patch.cwd !== undefined ? patch.cwd : codebase.localFolder;
    const nextRepoUrl = patch.repoUrl !== undefined ? patch.repoUrl : codebase.repoUrl;
    if (!nextCwd && !nextRepoUrl) {
      if (primaryCodebaseWorkspace) {
        removeWorkspace.mutate(primaryCodebaseWorkspace.id);
      }
      return;
    }

    const data: Record<string, unknown> = {
      ...(patch.cwd !== undefined ? { cwd: patch.cwd } : {}),
      ...(patch.repoUrl !== undefined ? { repoUrl: patch.repoUrl } : {}),
      ...(deriveSourceType(nextCwd, nextRepoUrl) ? { sourceType: deriveSourceType(nextCwd, nextRepoUrl) } : {}),
      isPrimary: true,
    };

    if (primaryCodebaseWorkspace) {
      updateWorkspace.mutate({ workspaceId: primaryCodebaseWorkspace.id, data });
      return;
    }

    createWorkspace.mutate(data);
  };

  const submitLocalWorkspace = () => {
    const cwd = workspaceCwd.trim();
    if (!cwd) {
      setWorkspaceError(null);
      persistCodebase({ cwd: null });
      return;
    }
    if (!isAbsolutePath(cwd)) {
      setWorkspaceError("Local folder must be a full absolute path.");
      return;
    }
    setWorkspaceError(null);
    persistCodebase({ cwd });
  };

  const submitRepoWorkspace = () => {
    const repoUrl = workspaceRepoUrl.trim();
    if (!repoUrl) {
      setWorkspaceError(null);
      persistCodebase({ repoUrl: null });
      return;
    }
    if (!looksLikeRepoUrl(repoUrl)) {
      setWorkspaceError("Repo must use a valid GitHub or GitHub Enterprise repo URL.");
      return;
    }
    setWorkspaceError(null);
    persistCodebase({ repoUrl });
  };

  const clearLocalWorkspace = () => {
    const confirmed = window.confirm(
      codebase.repoUrl
        ? "Clear local folder from this workspace?"
        : "Delete this workspace local folder?",
    );
    if (!confirmed) return;
    persistCodebase({ cwd: null });
  };

  const clearRepoWorkspace = () => {
    const hasLocalFolder = Boolean(codebase.localFolder);
    const confirmed = window.confirm(
      hasLocalFolder
        ? "Clear repo from this workspace?"
        : "Delete this workspace repo?",
    );
    if (!confirmed) return;
    if (primaryCodebaseWorkspace && hasLocalFolder) {
      updateWorkspace.mutate({
        workspaceId: primaryCodebaseWorkspace.id,
        data: { repoUrl: null, repoRef: null, defaultRef: null, sourceType: deriveSourceType(codebase.localFolder, null) },
      });
      return;
    }
    persistCodebase({ repoUrl: null });
  };

  const editable = Boolean(onUpdate || onFieldUpdate);
  const accent = project.color?.trim() || "#c2410c";

  return (
    <div className="space-y-5">
      {/* ── Compact identity header + fields ── */}
      <section
        className="relative overflow-hidden rounded-3xl border-2 bg-card p-5 shadow-md"
        style={{ borderColor: accentTint(accent, 35) }}
      >
        <span
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-2"
          style={{ backgroundColor: accent }}
        />
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-white"
          style={{ backgroundColor: accent }}
        >
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/20 text-white ring-1 ring-white/30">
              <FolderKanban className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-lg font-black tracking-tight text-white">Project identity</h2>
              <p className="text-xs font-semibold text-white/85">Core properties, ownership, and linked goals.</p>
            </div>
          </div>
          <Link
            to={`${projectUrl(project)}/workspaces`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-xs font-black shadow-sm transition-opacity hover:opacity-90"
            style={{ color: accentTint(accent, 72, "#000000") }}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Workspaces
            <span aria-hidden="true">→</span>
          </Link>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="min-w-0 space-y-4">
                <div>
                  <FieldLabel label="Name" state={fieldState("name")} />
                  {editable ? (
                    <DraftInput
                      value={project.name}
                      onCommit={(name) => commitField("name", { name })}
                      immediate
                      className="mt-1 w-full rounded-xl border-2 border-border bg-card px-3 py-2 text-lg font-black text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary"
                      placeholder="Project name"
                    />
                  ) : (
                    <span className="mt-1 block text-lg font-black text-foreground">{project.name}</span>
                  )}
                </div>
                <div>
                  <FieldLabel label="Description" state={fieldState("description")} />
                  {editable ? (
                    <InlineEditor
                      value={project.description ?? ""}
                      onSave={(description) => commitField("description", { description })}
                      nullable
                      as="p"
                      className="mt-1 text-sm font-semibold text-foreground/80"
                      placeholder="Add a description..."
                      multiline
                    />
                  ) : (
                    <p className="mt-1 text-sm font-semibold text-muted-foreground">
                      {project.description?.trim() || "No description"}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid content-start gap-3 sm:grid-cols-2">
                <div
                  className="rounded-2xl border-2 p-3"
                  style={{ backgroundColor: accentTint(accent, 10), borderColor: accentTint(accent, 28) }}
                >
                  <FieldLabel label="Status" state={fieldState("status")} />
                  <div className="mt-1.5">
                    {editable ? (
                      <ProjectStatusPicker
                        status={project.status}
                        onChange={(status) => commitField("status", { status })}
                      />
                    ) : (
                      <StatusBadge status={project.status} />
                    )}
                  </div>
                </div>
                <div
                  className="rounded-2xl border-2 p-3"
                  style={{ backgroundColor: accentTint(accent, 10), borderColor: accentTint(accent, 28) }}
                >
                  <FieldLabel label="Team" state={fieldState("team")} />
                  <div className="mt-1.5">
                    {editable ? (
                      <select
                        className="h-9 w-full rounded-lg border-2 border-border bg-card px-2 text-sm font-bold text-foreground outline-none focus:border-primary"
                        value={project.teamId ?? ""}
                        onChange={(event) => {
                          const teamId = event.target.value || null;
                          const team = teams.find((entry) => entry.id === teamId) ?? null;
                          commitField("team", {
                            teamId,
                            leadAgentId: team?.leadAgentId ?? null,
                          });
                        }}
                      >
                        <option value="">Company-wide (no team)</option>
                        {teams.map((team) => (
                          <option key={team.id} value={team.id}>
                            {team.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-sm font-bold text-foreground">
                        {projectTeam?.name ?? "Company-wide (no team)"}
                      </span>
                    )}
                  </div>
                </div>
                <div
                  className="rounded-2xl border-2 p-3"
                  style={{ backgroundColor: accentTint(accent, 10), borderColor: accentTint(accent, 28) }}
                >
                  <FieldLabel label="Lead" state={fieldState("lead")} />
                  <div className="mt-1.5">
                    {editable ? (
                      <select
                        className="h-9 w-full rounded-lg border-2 border-border bg-card px-2 text-sm font-bold text-foreground outline-none focus:border-primary"
                        value={project.leadAgentId ?? ""}
                        onChange={(event) => {
                          commitField("lead", { leadAgentId: event.target.value || null });
                        }}
                      >
                        <option value="">No lead</option>
                        {leadOptions.map((agent) => (
                          <option key={agent.id} value={agent.id}>
                            {agent.name}
                          </option>
                        ))}
                      </select>
                    ) : projectLead ? (
                      <span className="inline-flex items-center gap-2 text-sm font-bold text-foreground">
                        <AgentAvatar name={projectLead.name} icon={projectLead.icon} size="xs" />
                        {projectLead.name}
                      </span>
                    ) : (
                      <span className="text-sm font-bold text-foreground">No lead</span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div>
              <FieldLabel label="Goals" state={fieldState("goals")} />
              {linkedGoals.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {linkedGoals.map((goal) => (
                    <span
                      key={goal.id}
                      className="inline-flex items-center gap-1.5 rounded-xl border-2 px-2.5 py-1 text-xs font-bold text-foreground"
                      style={{ backgroundColor: accentTint(accent, 12), borderColor: accentTint(accent, 30) }}
                    >
                      <Link to={`/goals/${goal.id}`} className="hover:underline break-words min-w-0">
                        {goal.title}
                      </Link>
                      {editable && (
                        <button
                          className="text-muted-foreground hover:text-foreground"
                          type="button"
                          onClick={() => removeGoal(goal.id)}
                          aria-label={`Remove goal ${goal.title}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              )}
              {editable && (
                <div className="mt-2">
                  <Popover open={goalOpen} onOpenChange={setGoalOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        size="xs"
                        className={cn("h-7 w-fit px-2 font-black text-white hover:opacity-90", linkedGoals.length > 0 && "ml-1")}
                        style={{ backgroundColor: accent }}
                        disabled={availableGoals.length === 0}
                      >
                        <Plus className="h-3 w-3 mr-1" />
                        Goal
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-56 p-1" align="start">
                      {availableGoals.length === 0 ? (
                        <div className="px-2 py-1.5 text-xs text-muted-foreground">
                          All goals linked.
                        </div>
                      ) : (
                        availableGoals.map((goal) => (
                          <button
                            key={goal.id}
                            className="flex items-center w-full px-2 py-1.5 text-xs rounded hover:bg-accent/50"
                            onClick={() => addGoal(goal.id)}
                          >
                            {goal.title}
                          </button>
                        ))
                      )}
                    </PopoverContent>
                  </Popover>
                </div>
              )}
            </div>

        <div className="mt-4 grid grid-cols-1 gap-2 border-t border-border/60 pt-4 sm:grid-cols-3">
          <HeroStatCell label="Created" value={formatDate(project.createdAt)} accent={accent} />
          <HeroStatCell label="Updated" value={formatDate(project.updatedAt)} accent={accent} />
          <HeroStatCell label="Target date" value={project.targetDate ? formatDate(project.targetDate) : "—"} accent={accent} />
        </div>
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        {/* ── Codebase ── */}
        <GlassCard
          className="flex flex-col gap-4 p-5"
          style={{ borderColor: accentTint(accent, 32), backgroundColor: accentTint(accent, 4) }}
        >
          <SectionTitle
            icon={Github}
            title="Codebase"
            accent={accent}
            description="Repo is the source of truth; local folder is where agents write code."
            trailing={
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    className="cursor-pointer inline-flex h-4 w-4 items-center justify-center rounded-full border border-border text-[10px] text-muted-foreground hover:text-foreground"
                    aria-label="Codebase help"
                  >
                    ?
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top">
                  Repo identifies the source of truth. Local folder is the default place agents write code.
                </TooltipContent>
              </Tooltip>
            }
          />

          <div className="space-y-3">
            <div className="space-y-1.5">
              <MicroLabel>Repo</MicroLabel>
              <div className="rounded-2xl border-2 border-border/60 bg-background/50 px-3 py-2.5 shadow-xs">
                {codebase.repoUrl ? (
                  <div className="flex items-center justify-between gap-2">
                    {isSafeExternalUrl(codebase.repoUrl) ? (
                      <a
                        href={codebase.repoUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground hover:underline"
                      >
                        <Github className="h-3 w-3 shrink-0" />
                        <span className="break-all min-w-0">{formatRepoUrl(codebase.repoUrl)}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    ) : (
                      <div className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                        <Github className="h-3 w-3 shrink-0" />
                        <span className="break-all min-w-0">{codebase.repoUrl}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="xs"
                        className="h-6 px-2"
                        onClick={() => {
                          setWorkspaceMode("repo");
                          setWorkspaceRepoUrl(codebase.repoUrl ?? "");
                          setWorkspaceError(null);
                        }}
                      >
                        Change repo
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        onClick={clearRepoWorkspace}
                        aria-label="Clear repo"
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-muted-foreground">Not set.</div>
                    <Button
                      variant="outline"
                      size="xs"
                      className="h-6 px-2"
                      onClick={() => {
                        setWorkspaceMode("repo");
                        setWorkspaceRepoUrl(codebase.repoUrl ?? "");
                        setWorkspaceError(null);
                      }}
                    >
                      Set repo
                    </Button>
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <MicroLabel>Local folder</MicroLabel>
              <div className="rounded-2xl border-2 border-border/60 bg-background/50 px-3 py-2.5 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="min-w-0 break-all font-mono text-xs font-semibold text-muted-foreground">
                      {codebase.effectiveLocalFolder}
                    </div>
                    {codebase.origin === "managed_checkout" && (
                      <div className="text-[11px] text-muted-foreground">Paperclip-managed folder.</div>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="outline"
                      size="xs"
                      className="h-6 px-2"
                      onClick={() => {
                        setWorkspaceMode("local");
                        setWorkspaceCwd(codebase.localFolder ?? "");
                        setWorkspaceError(null);
                      }}
                    >
                      {codebase.localFolder ? "Change local folder" : "Set local folder"}
                    </Button>
                    {codebase.localFolder ? (
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        onClick={clearLocalWorkspace}
                        aria-label="Clear local folder"
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            {hasAdditionalLegacyWorkspaces && (
              <p className="text-[11px] text-muted-foreground">
                Additional legacy workspace records exist on this project. Paperclip is using the primary workspace as the codebase view.
              </p>
            )}

            {primaryCodebaseWorkspace?.runtimeServices && primaryCodebaseWorkspace.runtimeServices.length > 0 ? (
              <div className="space-y-1.5">
                <MicroLabel>Runtime services</MicroLabel>
                <div className="space-y-1.5">
                  {primaryCodebaseWorkspace.runtimeServices.map((service) => (
                    <div
                      key={service.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-background/50 px-2.5 py-1.5"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-foreground">{service.serviceName}</span>
                          <span
                            className={cn(
                              "rounded-full px-1.5 py-0.5 text-[10px] uppercase tracking-wide",
                              service.status === "running"
                                ? "bg-green-500/15 text-green-700 dark:text-green-300"
                                : service.status === "failed"
                                  ? "bg-red-500/15 text-red-700 dark:text-red-300"
                                  : "bg-muted text-muted-foreground",
                            )}
                          >
                            {service.status}
                          </span>
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {service.url ? (
                            <a
                              href={service.url}
                              target="_blank"
                              rel="noreferrer"
                              className="hover:text-foreground hover:underline"
                            >
                              {service.url}
                            </a>
                          ) : (
                            service.command ?? "No URL"
                          )}
                        </div>
                      </div>
                      <div className="text-[10px] text-muted-foreground whitespace-nowrap">
                        {service.lifecycle}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {workspaceMode === "local" && (
            <div className="space-y-1.5 rounded-2xl border-2 border-border/60 bg-background/50 p-3">
              <div className="flex items-center gap-2">
                <input
                  className="w-full rounded-md border border-border bg-background/60 px-2.5 py-1.5 text-xs font-mono outline-none"
                  value={workspaceCwd}
                  onChange={(e) => setWorkspaceCwd(e.target.value)}
                  placeholder="/absolute/path/to/workspace"
                />
                <ChoosePathButton />
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="xs"
                  className="h-6 px-2"
                  disabled={(!workspaceCwd.trim() && !primaryCodebaseWorkspace) || createWorkspace.isPending || updateWorkspace.isPending}
                  onClick={submitLocalWorkspace}
                >
                  Save
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  className="h-6 px-2"
                  onClick={() => {
                    setWorkspaceMode(null);
                    setWorkspaceCwd("");
                    setWorkspaceError(null);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
          {workspaceMode === "repo" && (
            <div className="space-y-1.5 rounded-2xl border-2 border-border/60 bg-background/50 p-3">
              <input
                className="w-full rounded-md border border-border bg-background/60 px-2.5 py-1.5 text-xs outline-none"
                value={workspaceRepoUrl}
                onChange={(e) => setWorkspaceRepoUrl(e.target.value)}
                placeholder="https://github.com/org/repo"
              />
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="xs"
                  className="h-6 px-2"
                  disabled={(!workspaceRepoUrl.trim() && !primaryCodebaseWorkspace) || createWorkspace.isPending || updateWorkspace.isPending}
                  onClick={submitRepoWorkspace}
                >
                  Save
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  className="h-6 px-2"
                  onClick={() => {
                    setWorkspaceMode(null);
                    setWorkspaceRepoUrl("");
                    setWorkspaceError(null);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
          {workspaceError && (
            <p className="text-xs text-destructive">{workspaceError}</p>
          )}
          {createWorkspace.isError && (
            <p className="text-xs text-destructive">Failed to save workspace.</p>
          )}
          {removeWorkspace.isError && (
            <p className="text-xs text-destructive">Failed to delete workspace.</p>
          )}
          {updateWorkspace.isError && (
            <p className="text-xs text-destructive">Failed to update workspace.</p>
          )}
        </GlassCard>

        {/* ── Execution workspaces ── */}
        <GlassCard
          className="flex flex-col gap-4 p-5"
          style={{ borderColor: accentTint(accent, 32), backgroundColor: accentTint(accent, 4) }}
        >
          <SectionTitle
            icon={GitBranch}
            title="Execution workspaces"
            accent={accent}
            description="Project-owned defaults for isolated task checkouts."
            trailing={
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-border text-[10px] text-muted-foreground hover:text-foreground"
                    aria-label="Execution workspaces help"
                  >
                    ?
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top">
                  Project-owned defaults for isolated task checkouts and execution workspace behavior.
                </TooltipContent>
              </Tooltip>
            }
          />

          {isolatedWorkspacesEnabled ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3 rounded-2xl border-2 border-border/60 bg-background/50 px-3 py-2.5 shadow-xs">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-sm font-black tracking-tight text-foreground">
                    <span>Enable isolated task checkouts</span>
                    <SaveIndicator state={fieldState("execution_workspace_enabled")} />
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Let tasks choose between the project's primary checkout and an isolated execution workspace.
                  </div>
                </div>
                {editable ? (
                  <ToggleSwitch
                    checked={executionWorkspacesEnabled}
                    onCheckedChange={() =>
                      commitField(
                        "execution_workspace_enabled",
                        updateExecutionWorkspacePolicy({ enabled: !executionWorkspacesEnabled })!,
                      )}
                  />
                ) : (
                  <span className="text-xs text-muted-foreground">
                    {executionWorkspacesEnabled ? "Enabled" : "Disabled"}
                  </span>
                )}
              </div>

              {executionWorkspacesEnabled ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 text-sm">
                        <span className="font-bold text-foreground">New tasks default to isolated checkout</span>
                        <SaveIndicator state={fieldState("execution_workspace_default_mode")} />
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        If disabled, new tasks stay on the project's primary checkout unless someone opts in.
                      </div>
                    </div>
                    <ToggleSwitch
                      checked={executionWorkspaceDefaultMode === "isolated_workspace"}
                      onCheckedChange={() =>
                        commitField(
                          "execution_workspace_default_mode",
                          updateExecutionWorkspacePolicy({
                            defaultMode:
                              executionWorkspaceDefaultMode === "isolated_workspace"
                                ? "shared_workspace"
                                : "isolated_workspace",
                          })!,
                        )}
                    />
                  </div>

                  <div className="border-t border-border/60 pt-2">
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 py-1 text-xs font-bold text-muted-foreground transition-colors hover:text-foreground"
                      onClick={() => setExecutionWorkspaceAdvancedOpen((open) => !open)}
                    >
                      {executionWorkspaceAdvancedOpen
                        ? "Hide advanced checkout settings"
                        : "Show advanced checkout settings"}
                    </button>
                  </div>

                  {executionWorkspaceAdvancedOpen ? (
                    <div className="space-y-3">
                      <div className="text-xs text-muted-foreground">
                        Host-managed implementation: <span className="text-foreground">Git worktree</span>
                      </div>
                      {showExecutionWorkspaceEnvironmentControl ? (
                        <div>
                          <div className="mb-1 flex items-center gap-1.5">
                            <label className="flex items-center gap-2 text-xs text-muted-foreground">
                              <span>Environment</span>
                              <SaveIndicator state={fieldState("execution_workspace_environment")} />
                            </label>
                          </div>
                          <select
                            className="h-8 w-full rounded-md border border-border bg-background/60 px-2.5 text-xs outline-none"
                            value={executionWorkspaceEnvironmentId}
                            onChange={(e) =>
                              commitField(
                                "execution_workspace_environment",
                                updateExecutionWorkspacePolicy({
                                  environmentId: e.target.value || null,
                                })!,
                              )}
                          >
                            <option value="">No environment</option>
                            {runSelectableEnvironments.map((environment) => (
                              <option key={environment.id} value={environment.id}>
                                {environment.name} · {environment.driver}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : null}
                      <div>
                        <div className="mb-1 flex items-center gap-1.5">
                          <label className="flex items-center gap-2 text-xs text-muted-foreground">
                            <span>Base ref</span>
                            <SaveIndicator state={fieldState("execution_workspace_base_ref")} />
                          </label>
                        </div>
                        <DraftInput
                          value={executionWorkspaceStrategy.baseRef ?? ""}
                          onCommit={(value) =>
                            commitField("execution_workspace_base_ref", {
                              ...updateExecutionWorkspacePolicy({
                                workspaceStrategy: {
                                  ...executionWorkspaceStrategy,
                                  type: "git_worktree",
                                  baseRef: value || null,
                                },
                              })!,
                            })}
                          immediate
                          className="w-full rounded-md border border-border bg-background/60 px-2.5 py-1.5 text-xs font-mono outline-none"
                          placeholder="origin/main"
                        />
                      </div>
                      <div>
                        <div className="mb-1 flex items-center gap-1.5">
                          <label className="flex items-center gap-2 text-xs text-muted-foreground">
                            <span>Branch template</span>
                            <SaveIndicator state={fieldState("execution_workspace_branch_template")} />
                          </label>
                        </div>
                        <DraftInput
                          value={executionWorkspaceStrategy.branchTemplate ?? ""}
                          onCommit={(value) =>
                            commitField("execution_workspace_branch_template", {
                              ...updateExecutionWorkspacePolicy({
                                workspaceStrategy: {
                                  ...executionWorkspaceStrategy,
                                  type: "git_worktree",
                                  branchTemplate: value || null,
                                },
                              })!,
                            })}
                          immediate
                          className="w-full rounded-md border border-border bg-background/60 px-2.5 py-1.5 text-xs font-mono outline-none"
                          placeholder="{{issue.identifier}}-{{slug}}"
                        />
                      </div>
                      <div>
                        <div className="mb-1 flex items-center gap-1.5">
                          <label className="flex items-center gap-2 text-xs text-muted-foreground">
                            <span>Worktree parent dir</span>
                            <SaveIndicator state={fieldState("execution_workspace_worktree_parent_dir")} />
                          </label>
                        </div>
                        <DraftInput
                          value={executionWorkspaceStrategy.worktreeParentDir ?? ""}
                          onCommit={(value) =>
                            commitField("execution_workspace_worktree_parent_dir", {
                              ...updateExecutionWorkspacePolicy({
                                workspaceStrategy: {
                                  ...executionWorkspaceStrategy,
                                  type: "git_worktree",
                                  worktreeParentDir: value || null,
                                },
                              })!,
                            })}
                          immediate
                          className="w-full rounded-md border border-border bg-background/60 px-2.5 py-1.5 text-xs font-mono outline-none"
                          placeholder=".paperclip/worktrees"
                        />
                      </div>
                      <div>
                        <div className="mb-1 flex items-center gap-1.5">
                          <label className="flex items-center gap-2 text-xs text-muted-foreground">
                            <span>Provision command</span>
                            <SaveIndicator state={fieldState("execution_workspace_provision_command")} />
                          </label>
                        </div>
                        <DraftInput
                          value={executionWorkspaceStrategy.provisionCommand ?? ""}
                          onCommit={(value) =>
                            commitField("execution_workspace_provision_command", {
                              ...updateExecutionWorkspacePolicy({
                                workspaceStrategy: {
                                  ...executionWorkspaceStrategy,
                                  type: "git_worktree",
                                  provisionCommand: value || null,
                                },
                              })!,
                            })}
                          immediate
                          className="w-full rounded-md border border-border bg-background/60 px-2.5 py-1.5 text-xs font-mono outline-none"
                          placeholder="bash ./scripts/provision-worktree.sh"
                        />
                      </div>
                      <div>
                        <div className="mb-1 flex items-center gap-1.5">
                          <label className="flex items-center gap-2 text-xs text-muted-foreground">
                            <span>Teardown command</span>
                            <SaveIndicator state={fieldState("execution_workspace_teardown_command")} />
                          </label>
                        </div>
                        <DraftInput
                          value={executionWorkspaceStrategy.teardownCommand ?? ""}
                          onCommit={(value) =>
                            commitField("execution_workspace_teardown_command", {
                              ...updateExecutionWorkspacePolicy({
                                workspaceStrategy: {
                                  ...executionWorkspaceStrategy,
                                  type: "git_worktree",
                                  teardownCommand: value || null,
                                },
                              })!,
                            })}
                          immediate
                          className="w-full rounded-md border border-border bg-background/60 px-2.5 py-1.5 text-xs font-mono outline-none"
                          placeholder="bash ./scripts/teardown-worktree.sh"
                        />
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Provision runs inside the derived worktree before agent execution. Teardown is stored here for
                        future cleanup flows.
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Execution workspace controls are not enabled for this instance.
            </p>
          )}
        </GlassCard>

        {/* ── Env ── */}
        <GlassCard
          className="flex flex-col gap-4 p-5"
          style={{ borderColor: accentTint(accent, 32), backgroundColor: accentTint(accent, 4) }}
        >
          <SectionTitle
            icon={KeyRound}
            title="Environment"
            accent={accent}
            description="Variables applied to all runs for tasks in this project."
            trailing={<SaveIndicator state={fieldState("env")} />}
          />
          <EnvVarEditor
            value={project.env ?? {}}
            secrets={availableSecrets}
            onCreateSecret={async (name, value) => {
              const created = await createSecret.mutateAsync({ name, value });
              return created;
            }}
            onChange={(env) => commitField("env", { env: env ?? null })}
          />
          <p className="text-[11px] text-muted-foreground">
            Applied to all runs for tasks in this project. Project values override agent env on key conflicts.
          </p>
        </GlassCard>

        {/* ── Danger zone ── */}
        <GlassCard className="flex flex-col gap-4 border-destructive/30 p-5">
          <SectionTitle
            icon={AlertTriangle}
            title="Danger zone"
            tone="danger"
            description="Irreversible actions for this project."
          />
          {onArchive ? (
            <ArchiveDangerZone
              project={project}
              onArchive={onArchive}
              archivePending={archivePending}
            />
          ) : (
            <p className="text-xs text-muted-foreground">
              {project.archivedAt
                ? "This project is archived."
                : "Archiving is managed from the project page."}
            </p>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
