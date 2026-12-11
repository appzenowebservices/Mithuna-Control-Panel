import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  FolderKanban,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { useCompany } from "@/context/CompanyContext";
import { useBreadcrumbs } from "@/context/BreadcrumbContext";
import { useToast } from "@/context/ToastContext";
import { teamsApi } from "@/api/teams";
import { projectsApi } from "@/api/projects";
import { queryKeys } from "@/lib/queryKeys";
import { Link } from "@/lib/router";
import { PageSkeleton } from "@/components/PageSkeleton";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { Team } from "@paperclipai/shared";
import { PageHeader, GlassCard, CountBadge, IconChip, MetaPill } from "@/components/design-system";

const COLOR_PRESETS = ["#c2410c", "#0f766e", "#7c3aed", "#2563eb", "#be123c", "#4d7c0f"];

interface TeamDraft {
  name: string;
  description: string;
  color: string;
}

const EMPTY_DRAFT: TeamDraft = { name: "", description: "", color: COLOR_PRESETS[0] };

function TeamCard({ team, projectCount }: { team: Team; projectCount: number }) {
  const accent = team.color || "#c2410c";
  const agents = team.agentCount ?? 0;

  return (
    <Link
      to={`/teams/${team.id}`}
      className="group relative flex flex-col gap-4 overflow-hidden rounded-3xl border-2 border-border/80 bg-card/85 p-5 text-left no-underline shadow-lg backdrop-blur-md transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-2xl"
    >
      <span
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-1.5"
        style={{ background: accent }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-12 -top-12 h-32 w-32 rounded-full opacity-25 blur-2xl transition-opacity group-hover:opacity-40"
        style={{ background: accent }}
      />

      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className="flex size-11 shrink-0 items-center justify-center rounded-2xl border text-white shadow-sm"
            style={{ background: accent, borderColor: accent }}
          >
            <Users className="size-5" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-base font-black tracking-tight text-foreground">
              {team.name}
            </h3>
            <p className="mt-0.5 truncate text-xs font-medium text-muted-foreground">
              {team.description || "No description yet"}
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <MetaPill>
          <Users className="mr-1 h-3 w-3" />
          {agents} {agents === 1 ? "agent" : "agents"}
        </MetaPill>
        <MetaPill className={projectCount === 0 ? "border-amber-500/40 text-amber-700" : undefined}>
          <FolderKanban className="mr-1 h-3 w-3" />
          {projectCount} {projectCount === 1 ? "project" : "projects"}
        </MetaPill>
        {agents === 0 ? (
          <MetaPill className="text-amber-700">Needs an agent</MetaPill>
        ) : projectCount === 0 ? (
          <MetaPill className="text-amber-700">No project</MetaPill>
        ) : (
          <MetaPill className="text-emerald-700">Active team</MetaPill>
        )}
        <MetaPill>
          <span
            className="mr-1 inline-block h-2.5 w-2.5 rounded-full border border-border"
            style={{ background: accent }}
          />
          {accent}
        </MetaPill>
      </div>

      <div className="mt-auto flex items-center justify-between border-t border-border/60 pt-3 text-xs font-bold text-muted-foreground">
        <span>{new Date(team.createdAt).toLocaleDateString()}</span>
        <span className="inline-flex items-center gap-1 text-primary transition-transform group-hover:translate-x-0.5">
          Open team
          <ArrowRight className="size-3.5" />
        </span>
      </div>
    </Link>
  );
}

export function Teams() {
  const { selectedCompanyId } = useCompany();
  const { setBreadcrumbs } = useBreadcrumbs();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [draft, setDraft] = useState<TeamDraft>(EMPTY_DRAFT);
  const [createProject, setCreateProject] = useState(true);

  const { data: teams, isLoading } = useQuery({
    queryKey: queryKeys.teams.list(selectedCompanyId!),
    queryFn: () => teamsApi.list(selectedCompanyId!),
    enabled: !!selectedCompanyId,
  });

  const { data: projects = [] } = useQuery({
    queryKey: queryKeys.projects.list(selectedCompanyId!),
    queryFn: () => projectsApi.list(selectedCompanyId!),
    enabled: !!selectedCompanyId,
  });

  const projectCountByTeam = useMemo(() => {
    const counts = new Map<string, number>();
    for (const project of projects) {
      if (!project.teamId) continue;
      counts.set(project.teamId, (counts.get(project.teamId) ?? 0) + 1);
    }
    return counts;
  }, [projects]);

  const invalidate = () =>
    selectedCompanyId &&
    queryClient.invalidateQueries({ queryKey: queryKeys.teams.list(selectedCompanyId) });

  const createMutation = useMutation({
    mutationFn: () =>
      teamsApi.create(selectedCompanyId!, {
        name: draft.name.trim(),
        description: draft.description.trim() || null,
        color: draft.color,
        createProject,
      }),
    onSuccess: async () => {
      setDialogOpen(false);
      setDraft(EMPTY_DRAFT);
      setCreateProject(true);
      await Promise.all([
        invalidate(),
        queryClient.invalidateQueries({
          queryKey: queryKeys.projects.list(selectedCompanyId!),
        }),
      ]);
      pushToast({
        title: createProject ? "Team and project created" : "Team created",
        tone: "success",
      });
    },
    onError: (error) =>
      pushToast({
        title: "Could not create team",
        body: error instanceof Error ? error.message : "Unknown error",
        tone: "error",
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: (teamId: string) => teamsApi.delete(teamId, selectedCompanyId!),
    onSuccess: async () => {
      await invalidate();
      pushToast({ title: "Team deleted", tone: "success" });
    },
  });

  setBreadcrumbs([{ label: "Teams" }]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const rows = teams ?? [];
    if (!needle) return rows;
    return rows.filter((team) =>
      [team.name, team.description ?? ""]
        .some((value) => value.toLowerCase().includes(needle)),
    );
  }, [teams, search]);

  const totalAgents = useMemo(
    () => (teams ?? []).reduce((sum, team) => sum + (team.agentCount ?? 0), 0),
    [teams],
  );

  if (!selectedCompanyId) {
    return <EmptyState icon={Plus} message="Select a company to view teams." />;
  }

  if (isLoading) {
    return <PageSkeleton variant="list" />;
  }

  return (
    <div className="max-w-6xl space-y-7 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageHeader
          icon={Users}
          title="Teams"
          description="Organize your agents into focused teams. Every team becomes its own zone in the simulation."
        />
        <Button
          onClick={() => setDialogOpen(true)}
          className="h-10 cursor-pointer gap-2 rounded-xl px-4 font-bold shadow-sm"
        >
          <Plus className="h-4 w-4" />
          New team
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <GlassCard className="flex items-center justify-between px-4 py-3">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.14em] text-muted-foreground">
              Teams
            </p>
            <p className="mt-1 text-2xl font-black tabular-nums">{teams?.length ?? 0}</p>
          </div>
          <IconChip icon={Users} size="md" />
        </GlassCard>
        <GlassCard className="flex items-center justify-between px-4 py-3">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.14em] text-muted-foreground">
              Agents assigned
            </p>
            <p className="mt-1 text-2xl font-black tabular-nums">{totalAgents}</p>
          </div>
          <IconChip icon={Sparkles} size="md" />
        </GlassCard>
        <GlassCard className="flex items-center justify-between px-4 py-3">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.14em] text-muted-foreground">
              Unstaffed
            </p>
            <p className="mt-1 text-2xl font-black tabular-nums">
              {(teams ?? []).filter((team) => (team.agentCount ?? 0) === 0).length}
            </p>
          </div>
          <IconChip icon={Users} size="md" />
        </GlassCard>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative block w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search teams"
            className="h-10 rounded-xl pl-9"
          />
        </label>
        {teams && teams.length > 0 ? (
          <CountBadge>
            {filtered.length} of {teams.length} teams
          </CountBadge>
        ) : null}
      </div>

      {teams && teams.length === 0 ? (
        <EmptyState
          icon={Users}
          message="Create your first team to organize agents and unlock a team zone in the simulation."
          action="Create Team"
          onAction={() => setDialogOpen(true)}
        />
      ) : filtered.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border px-6 py-14 text-center">
          <p className="text-sm font-semibold">No teams match “{search}”.</p>
          <p className="mt-1 text-sm text-muted-foreground">Try a different name.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((team) => (
            <div key={team.id} className="group/card relative">
              <TeamCard team={team} projectCount={projectCountByTeam.get(team.id) ?? 0} />
              <button
                type="button"
                title={`Delete ${team.name}`}
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  if (window.confirm(`Delete team “${team.name}”? This cannot be undone.`)) {
                    deleteMutation.mutate(team.id);
                  }
                }}
                className="absolute right-3 top-4 rounded-lg border border-border/60 bg-card/90 p-1.5 text-muted-foreground opacity-0 shadow-sm transition-opacity hover:border-destructive/40 hover:text-destructive group-hover/card:opacity-100"
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md gap-0 overflow-hidden rounded-2xl p-0">
          <div className="border-b border-border/70 px-5 py-4">
            <DialogHeader>
              <DialogTitle className="text-base font-bold">New team</DialogTitle>
              <DialogDescription>
                Give the team a name and color. You can assign agents and a lead afterwards.
              </DialogDescription>
            </DialogHeader>
          </div>
          <div className="space-y-4 px-5 py-5">
            <label className="block space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                Name
              </span>
              <Input
                value={draft.name}
                onChange={(event) => setDraft((prev) => ({ ...prev, name: event.target.value }))}
                placeholder="e.g. Growth, Support, Research"
                autoFocus
                onKeyDown={(event) => {
                  if (event.key === "Enter" && draft.name.trim()) createMutation.mutate();
                }}
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                Description
              </span>
              <textarea
                value={draft.description}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, description: event.target.value }))
                }
                rows={3}
                placeholder="What is this team responsible for?"
                className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none transition-colors focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>
            <div className="space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                Color
              </span>
              <div className="flex flex-wrap gap-2">
                {COLOR_PRESETS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Use color ${color}`}
                    onClick={() => setDraft((prev) => ({ ...prev, color }))}
                    className={cn(
                      "size-8 rounded-full border-2 transition-transform hover:scale-105",
                      draft.color === color ? "border-foreground" : "border-transparent",
                    )}
                    style={{ background: color }}
                  />
                ))}
              </div>
            </div>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-background/60 p-3">
              <input
                type="checkbox"
                checked={createProject}
                onChange={(event) => setCreateProject(event.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0"
              />
              <span className="text-sm">
                <span className="font-bold text-foreground">Create a project for this team</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Recommended. The project is linked to this team so work has an owner from day one.
                </span>
              </span>
            </label>
          </div>
          <DialogFooter className="border-t border-border/70 px-5 py-3">
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => createMutation.mutate()}
              disabled={createMutation.isPending || !draft.name.trim()}
            >
              {createMutation.isPending ? "Creating…" : "Create team"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
