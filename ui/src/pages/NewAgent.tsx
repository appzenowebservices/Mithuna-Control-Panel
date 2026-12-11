import { useState, useEffect, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "@/lib/router";
import { useCompany } from "../context/CompanyContext";
import { useBreadcrumbs } from "../context/BreadcrumbContext";
import { agentsApi } from "../api/agents";
import { companySkillsApi } from "../api/companySkills";
import { issuesApi } from "../api/issues";
import { projectsApi } from "../api/projects";
import { teamsApi } from "../api/teams";
import { queryKeys } from "../lib/queryKeys";
import { resolveSkillSummaryText } from "../lib/company-skill-summary";
import { AGENT_ROLES, type AdapterEnvironmentTestResult, type AgentPermissions } from "@paperclipai/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Shield, Users, Bot, Sparkles, ArrowRight, Check } from "lucide-react";
import { PageHeader, GlassCard, SectionHeader, MetaPill } from "@/components/design-system";
import { cn, agentUrl } from "../lib/utils";
import { roleLabels } from "../components/agent-config-primitives";
import {
  AgentConfigForm,
  AdapterEnvironmentResult,
  type CreateConfigValues,
} from "../components/AgentConfigForm";
import { defaultCreateValues } from "../components/agent-config-defaults";
import { getUIAdapter, listUIAdapters } from "../adapters";
import { useDisabledAdaptersSync } from "../adapters/use-disabled-adapters";
import { isValidAdapterType } from "../adapters/metadata";
import { ReportsToPicker } from "../components/ReportsToPicker";
import { buildNewAgentHirePayload } from "../lib/new-agent-hire-payload";
import { TrustPresetSection } from "../components/TrustPresetSection";
import { buildPermissionsForTrustPreset, getTrustPreset } from "../lib/trust-policy-ui";
import { DEFAULT_CODEX_LOCAL_BYPASS_APPROVALS_AND_SANDBOX } from "@paperclipai/adapter-codex-local";
import { DEFAULT_CURSOR_LOCAL_MODEL } from "@paperclipai/adapter-cursor-local";
import { DEFAULT_GEMINI_LOCAL_MODEL } from "@paperclipai/adapter-gemini-local";
import { DEFAULT_OPENCODE_LOCAL_MODEL, isValidOpenCodeModelId } from "@paperclipai/adapter-opencode-local";

function createValuesForAdapterType(
  adapterType: CreateConfigValues["adapterType"],
): CreateConfigValues {
  const { adapterType: _discard, ...defaults } = defaultCreateValues;
  const nextValues: CreateConfigValues = { ...defaults, adapterType };
  if (adapterType === "codex_local") {
    nextValues.dangerouslyBypassSandbox =
      DEFAULT_CODEX_LOCAL_BYPASS_APPROVALS_AND_SANDBOX;
  } else if (adapterType === "gemini_local") {
    nextValues.model = DEFAULT_GEMINI_LOCAL_MODEL;
  } else if (adapterType === "cursor") {
    nextValues.model = DEFAULT_CURSOR_LOCAL_MODEL;
  } else if (adapterType === "opencode_local") {
    nextValues.model = DEFAULT_OPENCODE_LOCAL_MODEL;
  } else if (adapterType === "hermes_local") {
    nextValues.instructionsFilePath = "agents/AGENTS.md";
  }
  return nextValues;
}

const STEPS = [
  { id: "identity", title: "Identity", hint: "Name, role and team" },
  { id: "runtime", title: "Runtime", hint: "Adapter, model and command" },
  { id: "permissions", title: "Permissions", hint: "Trust and autonomy" },
  { id: "skills", title: "Skills", hint: "Company skill library" },
  { id: "review", title: "Review", hint: "Confirm and create" },
] as const;

export function NewAgent() {
  const { selectedCompanyId } = useCompany();
  const { setBreadcrumbs } = useBreadcrumbs();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const presetAdapterType = searchParams.get("adapterType");

  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [role, setRole] = useState("general");
  const [reportsTo, setReportsTo] = useState<string | null>(null);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [configValues, setConfigValues] = useState<CreateConfigValues>(defaultCreateValues);
  const [permissions, setPermissions] = useState<Partial<AgentPermissions>>(
    buildPermissionsForTrustPreset(null, "standard"),
  );
  const [selectedSkillKeys, setSelectedSkillKeys] = useState<string[]>([]);
  const [roleOpen, setRoleOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [showRuntimePicker, setShowRuntimePicker] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [testAgentAction, setTestAgentAction] = useState<(() => void) | null>(null);
  const [testAgentState, setTestAgentState] = useState({ disabled: true, pending: false });
  const [testAgentFeedback, setTestAgentFeedback] = useState<{
    errorMessage: string | null;
    result: AdapterEnvironmentTestResult | null;
  }>({
    errorMessage: null,
    result: null,
  });

  const { data: agents } = useQuery({
    queryKey: queryKeys.agents.list(selectedCompanyId!),
    queryFn: () => agentsApi.list(selectedCompanyId!),
    enabled: !!selectedCompanyId,
  });

  const { data: companySkills } = useQuery({
    queryKey: queryKeys.companySkills.list(selectedCompanyId ?? ""),
    queryFn: () => companySkillsApi.list(selectedCompanyId!),
    enabled: Boolean(selectedCompanyId),
  });

  const lowTrustSelected = getTrustPreset(permissions) === "low_trust_review";

  const { data: boundaryProjects, isLoading: boundaryProjectsLoading } = useQuery({
    queryKey: selectedCompanyId ? queryKeys.projects.list(selectedCompanyId) : ["projects", "__low-trust-disabled"],
    queryFn: () => projectsApi.list(selectedCompanyId!),
    enabled: Boolean(selectedCompanyId && lowTrustSelected),
  });

  const { data: boundaryIssues, isLoading: boundaryIssuesLoading } = useQuery({
    queryKey: selectedCompanyId
      ? [...queryKeys.issues.list(selectedCompanyId), "low-trust-boundary-candidates"]
      : ["issues", "__low-trust-disabled"],
    queryFn: () => issuesApi.list(selectedCompanyId!, { limit: 100, sortField: "updated", sortDir: "desc" }),
    enabled: Boolean(selectedCompanyId && lowTrustSelected),
  });

  const { data: teams } = useQuery({
    queryKey: queryKeys.teams.list(selectedCompanyId!),
    queryFn: () => teamsApi.list(selectedCompanyId!),
    enabled: !!selectedCompanyId,
  });

  const isFirstAgent = !agents || agents.length === 0;
  const effectiveRole = isFirstAgent ? "ceo" : role;

  useEffect(() => {
    setBreadcrumbs([
      { label: "Agents", href: "/agents" },
      { label: "New Agent" },
    ]);
  }, [setBreadcrumbs]);

  useEffect(() => {
    if (isFirstAgent) {
      if (!name) setName("CEO");
      if (!title) setTitle("CEO");
    }
  }, [isFirstAgent]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const requested = presetAdapterType;
    if (!requested) return;
    if (!isValidAdapterType(requested)) return;
    setConfigValues((prev) => {
      if (prev.adapterType === requested) return prev;
      return createValuesForAdapterType(requested as CreateConfigValues["adapterType"]);
    });
  }, [presetAdapterType]);

  const createAgent = useMutation({
    mutationFn: (data: Record<string, unknown>) =>
      agentsApi.hire(selectedCompanyId!, data),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.agents.list(selectedCompanyId!) });
      queryClient.invalidateQueries({ queryKey: queryKeys.approvals.list(selectedCompanyId!) });
      navigate(agentUrl(result.agent));
    },
    onError: (error) => {
      setFormError(error instanceof Error ? error.message : "Failed to create agent");
    },
  });

  function buildAdapterConfig() {
    const adapter = getUIAdapter(configValues.adapterType);
    return adapter.buildAdapterConfig(configValues);
  }

  function handleSubmit() {
    if (!selectedCompanyId || !name.trim()) return;
    setFormError(null);
    if (configValues.adapterType === "opencode_local") {
      if (!isValidOpenCodeModelId(configValues.model)) {
        setFormError("OpenCode requires an explicit model in provider/model format.");
        return;
      }
    }
    createAgent.mutate(
      buildNewAgentHirePayload({
        name,
        effectiveRole,
        title,
        reportsTo,
        selectedTeamId,
        selectedSkillKeys,
        configValues,
        adapterConfig: buildAdapterConfig(),
        permissions,
      }),
    );
  }

  const availableSkills = (companySkills ?? []).filter((skill) => !skill.key.startsWith("paperclipai/paperclip/"));

  function toggleSkill(key: string, checked: boolean) {
    setSelectedSkillKeys((prev) => {
      if (checked) {
        return prev.includes(key) ? prev : [...prev, key];
      }
      return prev.filter((value) => value !== key);
    });
  }

  const handleTestAgentActionChange = useCallback((fn: (() => void) | null) => {
    setTestAgentAction(() => fn);
  }, []);

  const handleTestAgentStateChange = useCallback((state: { disabled: boolean; pending: boolean }) => {
    setTestAgentState(state);
  }, []);

  const handleTestAgentFeedbackChange = useCallback((feedback: {
    errorMessage: string | null;
    result: AdapterEnvironmentTestResult | null;
  }) => {
    setTestAgentFeedback(feedback);
  }, []);

  const selectedTeam = teams?.find((team) => team.id === selectedTeamId) ?? null;
  const adapterLabel =
    listUIAdapters().find((adapter) => adapter.type === configValues.adapterType)?.label ??
    configValues.adapterType;
  const canCreate = Boolean(name.trim()) && !createAgent.isPending;

  return (
    <div className="max-w-6xl space-y-5 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageHeader
          icon={Bot}
          title="Hire an agent"
          description="A few clear steps: identity, runtime, permissions, skills, then review."
        />
        <Button variant="outline" onClick={() => navigate("/agents")}>
          Cancel
        </Button>
      </div>

      {isFirstAgent ? (
        <div className="rounded-2xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
          <b>This will be the company CEO.</b>{" "}
          <span className="text-muted-foreground">
            The first agent gets the CEO role and can hire the rest of the team.
          </span>
        </div>
      ) : null}

      {/* Stepper */}
      <div className="flex items-center gap-1 overflow-x-auto rounded-2xl border border-border/70 bg-card/60 p-1.5">
        {STEPS.map((entry, index) => {
          const active = index === step;
          const done = index < step;
          return (
            <button
              key={entry.id}
              type="button"
              onClick={() => setStep(index)}
              className={cn(
                "flex min-w-0 flex-1 items-center gap-2 rounded-xl px-3 py-2 text-left transition-colors",
                active && "bg-primary/10 ring-1 ring-primary/30",
                !active && "hover:bg-muted/60",
              )}
            >
              <span
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-black",
                  active
                    ? "bg-primary text-primary-foreground"
                    : done
                      ? "bg-emerald-500/15 text-emerald-700"
                      : "bg-muted text-muted-foreground",
                )}
              >
                {done ? <Check className="size-3" /> : index + 1}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-xs font-bold">{entry.title}</span>
                <span className="block truncate text-[10px] text-muted-foreground">{entry.hint}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <div className={step === 0 ? "" : "hidden"}>
            <GlassCard className="space-y-4 p-5">
              <SectionHeader icon={Bot} title="Identity" />
              <p className="-mt-1 px-2 text-xs font-medium text-muted-foreground">
                Name the agent, give it a title, and place it in your org.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1.5">
                  <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                    Name
                  </span>
                  <input
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm font-semibold outline-none transition-colors placeholder:text-muted-foreground/50 focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring"
                    placeholder="Agent name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoFocus
                  />
                </label>
                <label className="space-y-1.5">
                  <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                    Title
                  </span>
                  <input
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm outline-none transition-colors placeholder:text-muted-foreground/50 focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring"
                    placeholder="e.g. VP of Engineering"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Popover open={roleOpen} onOpenChange={setRoleOpen}>
                  <PopoverTrigger asChild>
                    <button
                      className={cn(
                        "inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-semibold transition-colors hover:bg-accent/50",
                        isFirstAgent && "cursor-not-allowed opacity-60",
                      )}
                      disabled={isFirstAgent}
                    >
                      <Shield className="h-3.5 w-3.5 text-muted-foreground" />
                      {roleLabels[effectiveRole] ?? effectiveRole}
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className="w-40 p-1" align="start">
                    {AGENT_ROLES.map((r) => (
                      <button
                        key={r}
                        className={cn(
                          "flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-accent/50",
                          r === role && "bg-accent",
                        )}
                        onClick={() => {
                          setRole(r);
                          setRoleOpen(false);
                        }}
                      >
                        {roleLabels[r] ?? r}
                      </button>
                    ))}
                  </PopoverContent>
                </Popover>

                <ReportsToPicker
                  agents={agents ?? []}
                  value={reportsTo}
                  onChange={setReportsTo}
                  disabled={isFirstAgent}
                />

                <Popover open={teamOpen} onOpenChange={setTeamOpen}>
                  <PopoverTrigger asChild>
                    <button
                      className={cn(
                        "inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-semibold transition-colors hover:bg-accent/50",
                        !selectedTeamId && "text-muted-foreground",
                      )}
                    >
                      <Users size={14} className="text-muted-foreground" />
                      {selectedTeam?.name ?? "Select a team (optional)"}
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[220px] p-1" align="start">
                    {teams && teams.length > 0 ? (
                      teams.map((team) => (
                        <button
                          key={team.id}
                          className={cn(
                            "flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-accent/50",
                            selectedTeamId === team.id && "bg-accent",
                          )}
                          onClick={() => {
                            setSelectedTeamId(team.id);
                            setTeamOpen(false);
                          }}
                        >
                          {team.name}
                        </button>
                      ))
                    ) : (
                      <p className="px-2 py-1.5 text-xs text-muted-foreground">No teams yet</p>
                    )}
                  </PopoverContent>
                </Popover>
              </div>
            </GlassCard>
          </div>

          <div className={step === 1 ? "" : "hidden"}>
            <AgentConfigForm
              mode="create"
              sectionLayout="glass"
              showAdapterTypeField={showRuntimePicker}
              values={configValues}
              onChange={(patch) => setConfigValues((prev) => ({ ...prev, ...patch }))}
              onTestActionChange={handleTestAgentActionChange}
              onTestActionStateChange={handleTestAgentStateChange}
              onTestFeedbackChange={handleTestAgentFeedbackChange}
            />
          </div>

          <div className={step === 2 ? "" : "hidden"}>
            <GlassCard className="p-5">
              <SectionHeader icon={Shield} title="Trust & permissions" />
              <p className="-mt-1 px-2 text-xs font-medium text-muted-foreground">
                How much autonomy the agent gets.
              </p>
              <div className="mt-4">
                <TrustPresetSection
                  permissions={permissions}
                  onChange={setPermissions}
                  disabled={createAgent.isPending}
                  companyId={selectedCompanyId}
                  projectCandidates={(boundaryProjects ?? []).map((project) => ({
                    id: project.id,
                    label: project.name,
                  }))}
                  issueCandidates={(boundaryIssues ?? []).map((issue) => ({
                    id: issue.id,
                    label: `${issue.identifier ?? issue.id.slice(0, 8)} Â· ${issue.title}`,
                  }))}
                  candidatesLoading={boundaryProjectsLoading || boundaryIssuesLoading}
                />
              </div>
            </GlassCard>
          </div>

          <div className={step === 3 ? "" : "hidden"}>
            <GlassCard className="p-5">
              <SectionHeader icon={Sparkles} title="Company skills" />
              <p className="-mt-1 px-2 text-xs font-medium text-muted-foreground">
                Optional skills from the company library. Runtime skills are added automatically.
              </p>
              {availableSkills.length === 0 ? (
                <p className="mt-4 text-sm text-muted-foreground">
                  No optional company skills installed yet.
                </p>
              ) : (
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {availableSkills.map((skill) => {
                    const inputId = `skill-${skill.id}`;
                    const checked = selectedSkillKeys.includes(skill.key);
                    const summaryText = resolveSkillSummaryText(skill, { fallbackKey: true });
                    return (
                      <label
                        key={skill.id}
                        htmlFor={inputId}
                        className="flex cursor-pointer items-start gap-3 rounded-xl border border-border/70 bg-background/50 p-3 transition-colors hover:border-primary/30"
                      >
                        <Checkbox
                          id={inputId}
                          checked={checked}
                          onCheckedChange={(next) => toggleSkill(skill.key, next === true)}
                          className="mt-0.5"
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold">{skill.name}</span>
                          {summaryText ? (
                            <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">
                              {summaryText}
                            </span>
                          ) : null}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </GlassCard>
          </div>

          {step === 4 ? (
            <GlassCard className="space-y-4 p-5">
              <SectionHeader icon={Sparkles} title="Review" />
              <p className="-mt-1 px-2 text-xs font-medium text-muted-foreground">
                Confirm the configuration before creating the agent.
              </p>
              <dl className="grid gap-2 sm:grid-cols-2">
                {[
                  ["Name", name.trim() || "—"],
                  ["Title", title.trim() || "—"],
                  ["Role", roleLabels[effectiveRole] ?? effectiveRole],
                  ["Team", selectedTeam?.name ?? "None"],
                  ["Reports to", agents?.find((agent) => agent.id === reportsTo)?.name ?? "Unassigned"],
                  ["Adapter", adapterLabel],
                  ["Model", String(configValues.model || "default")],
                  ["Trust", String(getTrustPreset(permissions) ?? "standard")],
                  ["Skills", String(selectedSkillKeys.length)],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-background/50 px-3 py-2 text-sm"
                  >
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="truncate font-semibold">{value}</dd>
                  </div>
                ))}
              </dl>
              {isFirstAgent ? (
                <p className="rounded-xl border border-primary/20 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
                  This agent becomes CEO and can hire the rest of the team.
                </p>
              ) : null}
            </GlassCard>
          ) : null}

          {/* Wizard footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card/70 px-3 py-2.5">
            <Button
              variant="ghost"
              onClick={() => setStep((value) => Math.max(0, value - 1))}
              disabled={step === 0}
            >
              Back
            </Button>
            <div className="flex items-center gap-2">
              <span className="hidden text-xs text-muted-foreground sm:block">
                Step {step + 1} of {STEPS.length}
              </span>
              {step === 1 ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={testAgentState.disabled}
                  onClick={() => testAgentAction?.()}
                >
                  {testAgentState.pending ? "Testing…" : "Test environment"}
                </Button>
              ) : null}
              {step < STEPS.length - 1 ? (
                <Button onClick={() => setStep((value) => Math.min(STEPS.length - 1, value + 1))}>
                  Next
                  <ArrowRight className="ml-1 size-4" />
                </Button>
              ) : (
                <Button
                  disabled={!canCreate}
                  onClick={handleSubmit}
                  className="gap-2"
                >
                  {createAgent.isPending ? "Creating…" : "Create agent"}
                  <ArrowRight className="size-4" />
                </Button>
              )}
            </div>
          </div>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-4">
          <GlassCard className="p-5">
            <div className="flex items-center gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-primary/30 bg-primary/10 text-primary">
                <Bot className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-base font-black">{name.trim() || "New agent"}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {title.trim() || roleLabels[effectiveRole] || "General"}
                </p>
              </div>
            </div>
            <div className="mt-4 space-y-2 border-t border-border/60 pt-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Team</span>
                <span className="truncate font-semibold">{selectedTeam?.name ?? "None"}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Adapter</span>
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate font-semibold">{adapterLabel}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setShowRuntimePicker((value) => !value);
                      setStep(1);
                    }}
                    className="shrink-0 text-[11px] font-bold text-primary underline-offset-2 hover:underline"
                  >
                    {showRuntimePicker ? "Hide" : "Change"}
                  </button>
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Model</span>
                <span className="max-w-[180px] truncate font-mono text-xs">
                  {String(configValues.model || "default")}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Trust</span>
                <MetaPill>{getTrustPreset(permissions) ?? "standard"}</MetaPill>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Skills</span>
                <span className="font-semibold">{selectedSkillKeys.length}</span>
              </div>
            </div>
          </GlassCard>

          {testAgentFeedback.errorMessage ? (
            <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {testAgentFeedback.errorMessage}
            </div>
          ) : null}
          {testAgentFeedback.result ? (
            <AdapterEnvironmentResult result={testAgentFeedback.result} />
          ) : null}
          {formError ? (
            <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {formError}
            </div>
          ) : null}

          <GlassCard className="p-4 text-xs text-muted-foreground">
            <b className="text-foreground">Step {step + 1}: {STEPS[step].title}</b>
            <p className="mt-1">{STEPS[step].hint}.</p>
            <p className="mt-2">
              The agent starts idle. You can assign tasks, change permissions, and attach skills later.
            </p>
          </GlassCard>
        </aside>
      </div>
    </div>
  );
}
