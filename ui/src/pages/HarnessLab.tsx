import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  FlaskConical,
  Gauge,
  GitBranch,
  History,
  Layers,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import type {
  HarnessEdit,
  HarnessEditStatus,
  HarnessEvalRun,
  HarnessEvalSuite,
  HarnessVersion,
} from "@paperclipai/shared";
import { useCompany } from "@/context/CompanyContext";
import { useBreadcrumbs } from "@/context/BreadcrumbContext";
import { useToastActions } from "@/context/ToastContext";
import { useCompanyAccess } from "@/hooks/useCompanyAccess";
import { agentsApi } from "@/api/agents";
import { harnessApi } from "@/api/harness";
import { queryKeys } from "@/lib/queryKeys";
import { cn, formatDate, formatDateTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  GlassCard,
  MetaPill,
  PageHeader,
  SectionHeader,
  StatCell,
} from "@/components/design-system";
import { PageSkeleton } from "@/components/PageSkeleton";
import { EmptyState } from "@/components/EmptyState";

const EDIT_STATUS_STYLE: Record<HarnessEditStatus, string> = {
  proposed: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  evaluating: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  promoted: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  reverted: "border-zinc-500/30 bg-zinc-500/10 text-zinc-700 dark:text-zinc-300",
  rejected: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
};

function StatusPill({ status }: { status: HarnessEditStatus }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-black uppercase tracking-wider",
        EDIT_STATUS_STYLE[status],
      )}
    >
      {status}
    </span>
  );
}

function VersionStatusPill({ status }: { status: HarnessVersion["status"] }) {
  const tone =
    status === "active"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
      : status === "draft"
        ? "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300"
        : "border-border bg-muted text-muted-foreground";
  return (
    <span
      className={cn(
        "inline-flex rounded-full border px-2 py-1 text-[10px] font-black uppercase tracking-wider",
        tone,
      )}
    >
      {status}
    </span>
  );
}

function percent(value: number | null | undefined) {
  if (value == null) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

function splitIds(value: string): string[] {
  return value
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function scoreTone(score: number | null | undefined) {
  if (score == null) return "text-muted-foreground";
  if (score >= 0.8) return "text-emerald-600 dark:text-emerald-400";
  if (score >= 0.5) return "text-amber-600 dark:text-amber-400";
  return "text-rose-600 dark:text-rose-400";
}

interface EditCardProps {
  edit: HarnessEdit;
  versionsById: Map<string, HarnessVersion>;
  suites: HarnessEvalSuite[];
  runs: HarnessEvalRun[];
  canDecide: boolean;
  companyId: string;
  onChanged: () => void;
}

function HarnessEditCard({
  edit,
  versionsById,
  suites,
  runs,
  canDecide,
  companyId,
  onChanged,
}: EditCardProps) {
  const { pushToast } = useToastActions();
  const [evaluating, setEvaluating] = useState(false);
  const [decisionNote, setDecisionNote] = useState("");
  const [suiteId, setSuiteId] = useState(suites[0]?.id ?? "");
  const [model, setModel] = useState(edit.model ?? "");
  const [summary, setSummary] = useState("");
  const [results, setResults] = useState<
    Record<string, { passed: boolean; score: string; notes: string }>
  >({});
  const [jsonError, setJsonError] = useState<string | null>(null);

  const candidate = versionsById.get(edit.candidateVersionId);
  const baseline = edit.baselineVersionId
    ? versionsById.get(edit.baselineVersionId)
    : null;
  const suite = suites.find((entry) => entry.id === suiteId) ?? null;
  const editRuns = runs
    .filter((run) => run.editId === edit.id)
    .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());
  const latestRun = editRuns[0] ?? null;

  useEffect(() => {
    if (!suite) return;
    setResults((current) => {
      const next: Record<string, { passed: boolean; score: string; notes: string }> = {};
      for (const task of suite.tasks) {
        next[task.id] = current[task.id] ?? { passed: true, score: "1", notes: "" };
      }
      return next;
    });
  }, [suite]);

  const evaluateMutation = useMutation({
    mutationFn: () => {
      if (!suite) throw new Error("Choose an evaluation suite first");
      const payload = suite.tasks.map((task) => {
        const result = results[task.id] ?? { passed: false, score: "0", notes: "" };
        return {
          taskId: task.id,
          passed: result.passed,
          ...(suite.metric === "score"
            ? { score: Number.parseFloat(result.score) || 0 }
            : {}),
          ...(result.notes.trim() ? { notes: result.notes.trim() } : {}),
        };
      });
      return harnessApi.evaluate(companyId, edit.id, {
        suiteId: suite.id,
        model: model.trim() || null,
        results: payload,
        summary: summary.trim() || null,
      });
    },
    onSuccess: (run) => {
      setEvaluating(false);
      setJsonError(null);
      pushToast({ title: `Evaluation recorded: ${percent(run.score)}`, tone: "success" });
      onChanged();
    },
    onError: (error: Error) => setJsonError(error.message),
  });

  const decisionMutation = useMutation({
    mutationFn: (action: "promote" | "revert" | "reject") => {
      const note = decisionNote.trim() || null;
      if (action === "promote") return harnessApi.promote(companyId, edit.id, note);
      if (action === "revert") return harnessApi.revert(companyId, edit.id, note);
      return harnessApi.reject(companyId, edit.id, note);
    },
    onSuccess: (_result, action) => {
      pushToast({
        title:
          action === "promote"
            ? "Harness edit promoted"
            : action === "revert"
              ? "Harness edit reverted"
              : "Harness edit rejected",
        tone: action === "promote" ? "success" : "info",
      });
      setDecisionNote("");
      onChanged();
    },
    onError: (error: Error) => {
      pushToast({ title: error.message, tone: "error" });
    },
  });

  const closed = edit.status === "promoted" || edit.status === "reverted" || edit.status === "rejected";

  return (
    <GlassCard className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill status={edit.status} />
            {edit.model ? <MetaPill>{edit.model}</MetaPill> : null}
            <MetaPill>{edit.harnessKey.replace(/^agent:/, "agent ")}</MetaPill>
          </div>
          <h3 className="mt-2 text-lg font-black tracking-tight text-foreground">{edit.title}</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            v{candidate?.version ?? "?"} against v{baseline?.version ?? "?"} · proposed{" "}
            {formatDate(edit.createdAt)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {latestRun ? (
            <div className="rounded-2xl border border-border/70 bg-background/60 px-3 py-2 text-right">
              <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                Latest score
              </p>
              <p className={cn("text-xl font-black tabular-nums", scoreTone(latestRun.score))}>
                {percent(latestRun.score)}
              </p>
            </div>
          ) : null}
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-2xl border border-border/60 bg-background/40 p-3">
          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
            Root cause
          </p>
          <p className="mt-1 whitespace-pre-wrap text-xs text-foreground/90">{edit.rootCause}</p>
        </div>
        <div className="rounded-2xl border border-border/60 bg-background/40 p-3">
          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
            Rationale
          </p>
          <p className="mt-1 whitespace-pre-wrap text-xs text-foreground/90">{edit.rationale}</p>
        </div>
        <div className="rounded-2xl border border-border/60 bg-background/40 p-3">
          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
            Predicted outcome
          </p>
          <p className="mt-1 whitespace-pre-wrap text-xs text-foreground/90">
            {edit.predictedOutcome}
          </p>
        </div>
        <div className="rounded-2xl border border-border/60 bg-background/40 p-3">
          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
            Observed outcome
          </p>
          <p className="mt-1 whitespace-pre-wrap text-xs text-foreground/90">
            {edit.observedOutcome ?? "Not evaluated yet."}
          </p>
        </div>
      </div>

      {edit.taskContext ? (
        <p className="text-xs text-muted-foreground">
          <span className="font-bold text-foreground">Task context:</span> {edit.taskContext}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {edit.evidence.runIds?.length ? <MetaPill>{edit.evidence.runIds.length} runs</MetaPill> : null}
        {edit.evidence.issueIds?.length ? (
          <MetaPill>{edit.evidence.issueIds.length} issues</MetaPill>
        ) : null}
        {edit.evidence.artifactIds?.length ? (
          <MetaPill>{edit.evidence.artifactIds.length} artifacts</MetaPill>
        ) : null}
        {edit.decisionNote ? <span className="italic">“{edit.decisionNote}”</span> : null}
      </div>

      {evaluating ? (
        <div className="rounded-2xl border border-border/80 bg-background/60 p-4">
          <div className="flex items-center justify-between gap-3">
            <SectionHeader title="Record evaluation" icon={ClipboardCheck} />
            <Button variant="ghost" size="sm" onClick={() => setEvaluating(false)}>
              Close
            </Button>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Suite</Label>
              <Select value={suiteId} onValueChange={setSuiteId}>
                <SelectTrigger className="mt-1 w-full">
                  <SelectValue placeholder="Choose a held-out suite" />
                </SelectTrigger>
                <SelectContent>
                  {suites.map((entry) => (
                    <SelectItem key={entry.id} value={entry.id}>
                      {entry.name} ({entry.tasks.length} tasks)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Model under test</Label>
              <Input
                className="mt-1"
                value={model}
                placeholder="e.g. gpt-5.2, claude-sonnet"
                onChange={(event) => setModel(event.target.value)}
              />
            </div>
          </div>

          {suite ? (
            <div className="mt-3 space-y-2">
              {suite.tasks.map((task) => {
                const result = results[task.id] ?? { passed: false, score: "0", notes: "" };
                return (
                  <div
                    key={task.id}
                    className="rounded-xl border border-border/60 bg-card/60 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-foreground">
                          {task.name ?? task.id}
                        </p>
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">
                          {task.prompt}
                        </p>
                      </div>
                      <label className="flex items-center gap-2 text-xs font-semibold text-foreground">
                        <input
                          type="checkbox"
                          checked={result.passed}
                          onChange={(event) =>
                            setResults((current) => ({
                              ...current,
                              [task.id]: {
                                ...result,
                                passed: event.target.checked,
                                score: event.target.checked ? "1" : "0",
                              },
                            }))
                          }
                        />
                        Passed
                      </label>
                    </div>
                    {suite.metric === "score" ? (
                      <div className="mt-2 flex items-center gap-2">
                        <Label className="text-[10px]">Score (0–1)</Label>
                        <Input
                          className="h-7 w-24"
                          type="number"
                          min={0}
                          max={1}
                          step={0.05}
                          value={result.score}
                          onChange={(event) =>
                            setResults((current) => ({
                              ...current,
                              [task.id]: { ...result, score: event.target.value },
                            }))
                          }
                        />
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              Create a held-out evaluation suite before recording a score.
            </div>
          )}

          <div className="mt-3">
            <Label>Summary (optional)</Label>
            <Textarea
              className="mt-1"
              rows={2}
              value={summary}
              placeholder="What changed in behaviour, and what still fails?"
              onChange={(event) => setSummary(event.target.value)}
            />
          </div>

          {jsonError ? (
            <p className="mt-2 text-xs font-semibold text-destructive">{jsonError}</p>
          ) : null}

          <div className="mt-3 flex justify-end">
            <Button
              onClick={() => evaluateMutation.mutate()}
              disabled={!suite || evaluateMutation.isPending}
            >
              <ClipboardCheck className="mr-2 h-4 w-4" />
              {evaluateMutation.isPending ? "Recording…" : "Record evaluation"}
            </Button>
          </div>
        </div>
      ) : null}

      {!closed ? (
        <div className="flex flex-col gap-3 border-t border-border/60 pt-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-1 flex-col gap-2">
            <Button variant="outline" size="sm" onClick={() => setEvaluating((value) => !value)}>
              <Gauge className="mr-2 h-4 w-4" />
              Evaluate
            </Button>
            {canDecide ? (
              <Input
                value={decisionNote}
                placeholder="Decision note (required context for the audit trail)"
                onChange={(event) => setDecisionNote(event.target.value)}
              />
            ) : null}
          </div>
          {canDecide ? (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => decisionMutation.mutate("reject")}
                disabled={decisionMutation.isPending}
              >
                <XCircle className="mr-2 h-4 w-4" />
                Reject
              </Button>
              <Button
                size="sm"
                onClick={() => decisionMutation.mutate("promote")}
                disabled={decisionMutation.isPending}
              >
                <ShieldCheck className="mr-2 h-4 w-4" />
                Promote
              </Button>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Promotion requires a company owner or admin.
            </p>
          )}
        </div>
      ) : edit.status === "promoted" ? (
        <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-3">
          <p className="text-xs text-muted-foreground">
            Promoted {edit.decidedAt ? formatDateTime(edit.decidedAt) : ""}. Revert restores the
            baseline version.
          </p>
          {canDecide ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => decisionMutation.mutate("revert")}
              disabled={decisionMutation.isPending}
            >
              <RotateCcw className="mr-2 h-4 w-4" />
              Revert
            </Button>
          ) : null}
        </div>
      ) : null}
    </GlassCard>
  );
}

export function HarnessLab() {
  const { selectedCompanyId } = useCompany();
  const { setBreadcrumbs } = useBreadcrumbs();
  const { pushToast } = useToastActions();
  const { canManageMembers } = useCompanyAccess(selectedCompanyId);
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<"loop" | "versions" | "suites" | "runs">("loop");
  const [showSnapshot, setShowSnapshot] = useState(false);
  const [showPropose, setShowPropose] = useState(false);
  const [showSuite, setShowSuite] = useState(false);

  const [snapshotAgentId, setSnapshotAgentId] = useState("");
  const [snapshotName, setSnapshotName] = useState("");

  const [baselineVersionId, setBaselineVersionId] = useState("");
  const [candidateConfig, setCandidateConfig] = useState("{}");
  const [editTitle, setEditTitle] = useState("");
  const [rootCause, setRootCause] = useState("");
  const [rationale, setRationale] = useState("");
  const [predictedOutcome, setPredictedOutcome] = useState("");
  const [editModel, setEditModel] = useState("");
  const [taskContext, setTaskContext] = useState("");
  const [runIds, setRunIds] = useState("");
  const [issueIds, setIssueIds] = useState("");
  const [artifactIds, setArtifactIds] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const [suiteName, setSuiteName] = useState("");
  const [suiteDescription, setSuiteDescription] = useState("");
  const [suiteMetric, setSuiteMetric] = useState<"pass_rate" | "score">("pass_rate");
  const [suiteHeldOut, setSuiteHeldOut] = useState(true);
  const [suiteBaseline, setSuiteBaseline] = useState("");
  const [suiteTasks, setSuiteTasks] = useState(
    JSON.stringify(
      [
        {
          id: "task-1",
          name: "Repository task",
          prompt: "Describe the task the harness must complete and how success is judged.",
          weight: 1,
        },
      ],
      null,
      2,
    ),
  );

  useEffect(() => {
    setBreadcrumbs([{ label: "Harness Lab" }]);
  }, [setBreadcrumbs]);

  const { data: overview, isLoading } = useQuery({
    queryKey: queryKeys.harness.overview(selectedCompanyId!),
    queryFn: () => harnessApi.overview(selectedCompanyId!),
    enabled: !!selectedCompanyId,
  });

  const { data: agents = [] } = useQuery({
    queryKey: queryKeys.agents.list(selectedCompanyId!),
    queryFn: () => agentsApi.list(selectedCompanyId!),
    enabled: !!selectedCompanyId,
  });

  const versions = overview?.versions ?? [];
  const edits = overview?.edits ?? [];
  const suites = overview?.suites ?? [];
  const runs = overview?.runs ?? [];

  const versionsById = useMemo(
    () => new Map(versions.map((version) => [version.id, version])),
    [versions],
  );
  const agentsById = useMemo(
    () => new Map(agents.map((agent) => [agent.id, agent])),
    [agents],
  );

  const activeVersions = versions.filter((version) => version.status === "active");
  const baselineVersion = versionsById.get(baselineVersionId) ?? null;

  useEffect(() => {
    if (!baselineVersionId && activeVersions[0]) {
      setBaselineVersionId(activeVersions[0].id);
    }
  }, [activeVersions, baselineVersionId]);

  useEffect(() => {
    if (baselineVersion) {
      setCandidateConfig(JSON.stringify(baselineVersion.config, null, 2));
      setEditModel(baselineVersion.model ?? "");
    }
    // Only reset the form when the chosen baseline changes, not on every
    // background refetch of the overview.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baselineVersionId]);

  const invalidate = () => {
    if (!selectedCompanyId) return;
    void queryClient.invalidateQueries({
      queryKey: queryKeys.harness.overview(selectedCompanyId),
    });
  };

  const snapshotMutation = useMutation({
    mutationFn: () =>
      harnessApi.snapshotVersion(selectedCompanyId!, {
        agentId: snapshotAgentId,
        ...(snapshotName.trim() ? { name: snapshotName.trim() } : {}),
      }),
    onSuccess: (version) => {
      pushToast({ title: `Snapshotted ${version.name} v${version.version}`, tone: "success" });
      setShowSnapshot(false);
      setSnapshotName("");
      invalidate();
    },
    onError: (error: Error) => pushToast({ title: error.message, tone: "error" }),
  });

  const proposeMutation = useMutation({
    mutationFn: async () => {
      if (!selectedCompanyId) throw new Error("Select a company first");
      if (!baselineVersion) throw new Error("Choose a baseline harness version");
      let config: Record<string, unknown>;
      try {
        const parsed = JSON.parse(candidateConfig);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new Error("Candidate config must be a JSON object");
        }
        config = parsed as Record<string, unknown>;
      } catch (error) {
        throw new Error(error instanceof Error ? error.message : "Invalid candidate config JSON");
      }
      if (!editTitle.trim() || !rootCause.trim() || !rationale.trim() || !predictedOutcome.trim()) {
        throw new Error("Title, root cause, rationale, and predicted outcome are required");
      }

      const candidate = await harnessApi.createCandidate(selectedCompanyId, {
        parentVersionId: baselineVersion.id,
        config,
        ...(editModel.trim() ? { model: editModel.trim() } : {}),
      });
      return harnessApi.proposeEdit(selectedCompanyId, {
        candidateVersionId: candidate.id,
        baselineVersionId: baselineVersion.id,
        title: editTitle.trim(),
        rootCause: rootCause.trim(),
        rationale: rationale.trim(),
        predictedOutcome: predictedOutcome.trim(),
        model: editModel.trim() || null,
        taskContext: taskContext.trim() || null,
        evidence: {
          runIds: splitIds(runIds),
          issueIds: splitIds(issueIds),
          artifactIds: splitIds(artifactIds),
        },
      });
    },
    onSuccess: (edit) => {
      pushToast({ title: `Proposed: ${edit.title}`, tone: "success" });
      setShowPropose(false);
      setEditTitle("");
      setRootCause("");
      setRationale("");
      setPredictedOutcome("");
      setTaskContext("");
      setRunIds("");
      setIssueIds("");
      setArtifactIds("");
      setFormError(null);
      invalidate();
    },
    onError: (error: Error) => setFormError(error.message),
  });

  const suiteMutation = useMutation({
    mutationFn: async () => {
      if (!selectedCompanyId) throw new Error("Select a company first");
      let tasks: Array<{ id: string; name?: string; prompt: string; weight?: number }>;
      try {
        tasks = JSON.parse(suiteTasks);
      } catch {
        throw new Error("Tasks must be valid JSON");
      }
      if (!Array.isArray(tasks) || tasks.length === 0) {
        throw new Error("Add at least one eval task");
      }
      const baseline = suiteBaseline.trim() ? Number.parseFloat(suiteBaseline) / 100 : null;
      if (baseline != null && (!Number.isFinite(baseline) || baseline < 0 || baseline > 1)) {
        throw new Error("Baseline score must be between 0 and 100");
      }
      return harnessApi.createSuite(selectedCompanyId, {
        name: suiteName.trim(),
        description: suiteDescription.trim() || null,
        metric: suiteMetric,
        heldOut: suiteHeldOut,
        tasks,
        baselineScore: baseline,
      });
    },
    onSuccess: (suite) => {
      pushToast({ title: `Eval suite created: ${suite.name}`, tone: "success" });
      setShowSuite(false);
      setSuiteName("");
      setSuiteDescription("");
      setSuiteBaseline("");
      setFormError(null);
      invalidate();
    },
    onError: (error: Error) => setFormError(error.message),
  });

  if (isLoading || !selectedCompanyId) {
    return <PageSkeleton />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={FlaskConical}
        title="Harness Lab"
        description="Self-Improvement Memory: diagnose → propose → predict → evaluate → promote or revert. Evidence, not prompt churn."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setShowSnapshot((value) => !value)}>
              <History className="mr-2 h-4 w-4" />
              Snapshot harness
            </Button>
            <Button onClick={() => setShowPropose((value) => !value)}>
              <Plus className="mr-2 h-4 w-4" />
              Propose edit
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <StatCell label="Active harnesses" value={overview?.stats.activeVersions ?? 0} />
        <StatCell label="Open edits" value={overview?.stats.openEdits ?? 0} />
        <StatCell label="Promoted" value={overview?.stats.promotedEdits ?? 0} />
        <StatCell label="Eval runs" value={overview?.stats.totalRuns ?? 0} />
        <StatCell
          label="Last promotion"
          value={
            overview?.stats.lastPromotionAt ? formatDate(overview.stats.lastPromotionAt) : "—"
          }
        />
      </div>

      <div className="flex flex-wrap gap-1 rounded-2xl border border-border/70 bg-card/60 p-1">
        {(
          [
            ["loop", "Improvement loop", GitBranch],
            ["versions", "Versions", Layers],
            ["suites", "Eval suites", ClipboardCheck],
            ["runs", "Runs", Gauge],
          ] as const
        ).map(([value, label, Icon]) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className={cn(
              "inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition-colors",
              tab === value
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
            )}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {showSnapshot ? (
        <GlassCard className="p-5">
          <SectionHeader title="Snapshot a live agent harness" icon={History} />
          <p className="mt-2 text-xs text-muted-foreground">
            Freeze the current instructions, skills, tools, MCP config, and model into an
            immutable active version. Previous active versions become superseded.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Agent</Label>
              <Select value={snapshotAgentId} onValueChange={setSnapshotAgentId}>
                <SelectTrigger className="mt-1 w-full">
                  <SelectValue placeholder="Choose an agent" />
                </SelectTrigger>
                <SelectContent>
                  {agents.map((agent) => (
                    <SelectItem key={agent.id} value={agent.id}>
                      {agent.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Name (optional)</Label>
              <Input
                className="mt-1"
                value={snapshotName}
                placeholder="Defaults to “{agent} harness”"
                onChange={(event) => setSnapshotName(event.target.value)}
              />
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setShowSnapshot(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => snapshotMutation.mutate()}
              disabled={!snapshotAgentId || snapshotMutation.isPending}
            >
              {snapshotMutation.isPending ? "Snapshotted…" : "Create snapshot"}
            </Button>
          </div>
        </GlassCard>
      ) : null}

      {showPropose ? (
        <GlassCard className="p-5">
          <SectionHeader title="Propose a harness edit" icon={Sparkles} />
          <p className="mt-2 text-xs text-muted-foreground">
            A proposal is a draft candidate version plus the reasoning that justifies it. It cannot
            go live until it beats the baseline on an eval suite and an owner/admin approves.
          </p>
          <div className="mt-4 grid gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>Baseline version</Label>
                <Select value={baselineVersionId} onValueChange={setBaselineVersionId}>
                  <SelectTrigger className="mt-1 w-full">
                    <SelectValue placeholder="Choose a baseline" />
                  </SelectTrigger>
                  <SelectContent>
                    {versions
                      .filter((version) => version.status === "active")
                      .map((version) => (
                        <SelectItem key={version.id} value={version.id}>
                          {version.name} v{version.version}
                          {version.model ? ` · ${version.model}` : ""}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                {activeVersions.length === 0 ? (
                  <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                    Snapshot an agent harness first.
                  </p>
                ) : null}
              </div>
              <div>
                <Label>Model under test</Label>
                <Input
                  className="mt-1"
                  value={editModel}
                  onChange={(event) => setEditModel(event.target.value)}
                  placeholder="Carried from the baseline if blank"
                />
              </div>
            </div>

            <div>
              <Label>Edit title</Label>
              <Input
                className="mt-1"
                value={editTitle}
                onChange={(event) => setEditTitle(event.target.value)}
                placeholder="e.g. Add repo preflight to the coding agent"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>Root cause</Label>
                <Textarea
                  className="mt-1"
                  rows={3}
                  value={rootCause}
                  onChange={(event) => setRootCause(event.target.value)}
                  placeholder="What failure or weakness in the harness caused this?"
                />
              </div>
              <div>
                <Label>Rationale</Label>
                <Textarea
                  className="mt-1"
                  rows={3}
                  value={rationale}
                  onChange={(event) => setRationale(event.target.value)}
                  placeholder="Why should this change address the root cause?"
                />
              </div>
            </div>

            <div>
              <Label>Predicted outcome</Label>
              <Textarea
                className="mt-1"
                rows={2}
                value={predictedOutcome}
                onChange={(event) => setPredictedOutcome(event.target.value)}
                placeholder="What measurable improvement do you expect, on which tasks?"
              />
            </div>

            <div>
              <Label>Task context</Label>
              <Textarea
                className="mt-1"
                rows={2}
                value={taskContext}
                onChange={(event) => setTaskContext(event.target.value)}
                placeholder="Repo, issue type, model, or environment this edit targets."
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label>Evidence run IDs</Label>
                <Input
                  className="mt-1"
                  value={runIds}
                  onChange={(event) => setRunIds(event.target.value)}
                  placeholder="comma separated"
                />
              </div>
              <div>
                <Label>Evidence issue IDs</Label>
                <Input
                  className="mt-1"
                  value={issueIds}
                  onChange={(event) => setIssueIds(event.target.value)}
                  placeholder="KAL-12, KAL-19"
                />
              </div>
              <div>
                <Label>Evidence artifact IDs</Label>
                <Input
                  className="mt-1"
                  value={artifactIds}
                  onChange={(event) => setArtifactIds(event.target.value)}
                  placeholder="comma separated"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <Label>Candidate harness config (JSON)</Label>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    baselineVersion
                      ? setCandidateConfig(JSON.stringify(baselineVersion.config, null, 2))
                      : undefined
                  }
                >
                  Reset from baseline
                </Button>
              </div>
              <Textarea
                className="mt-1 font-mono text-[11px]"
                rows={14}
                value={candidateConfig}
                onChange={(event) => setCandidateConfig(event.target.value)}
              />
            </div>

            {formError ? (
              <p className="text-xs font-semibold text-destructive">{formError}</p>
            ) : null}

            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setShowPropose(false)}>
                Cancel
              </Button>
              <Button
                onClick={() => proposeMutation.mutate()}
                disabled={!baselineVersion || proposeMutation.isPending}
              >
                {proposeMutation.isPending ? "Proposing…" : "Create proposal"}
              </Button>
            </div>
          </div>
        </GlassCard>
      ) : null}

      {tab === "loop" ? (
        <div className="space-y-4">
          <SectionHeader title="Improvement loop" icon={GitBranch} count={edits.length} countLabel="edit" />
          {edits.length === 0 ? (
            <EmptyState
              icon={GitBranch}
              message="No harness edits yet. Snapshot an agent, then propose an edit with a root cause, rationale, and predicted outcome."
              action="Propose edit"
              onAction={() => setShowPropose(true)}
            />
          ) : (
            <div className="space-y-4">
              {edits.map((edit) => (
                <HarnessEditCard
                  key={edit.id}
                  edit={edit}
                  versionsById={versionsById}
                  suites={suites}
                  runs={runs}
                  canDecide={canManageMembers}
                  companyId={selectedCompanyId}
                  onChanged={invalidate}
                />
              ))}
            </div>
          )}
        </div>
      ) : null}

      {tab === "versions" ? (
        <div className="space-y-4">
          <SectionHeader
            title="Harness versions"
            icon={Layers}
            count={versions.length}
            countLabel="version"
          />
          {versions.length === 0 ? (
            <EmptyState
              icon={Layers}
              message="No harness versions. Snapshot a live agent to start the lineage."
              action="Snapshot harness"
              onAction={() => setShowSnapshot(true)}
            />
          ) : (
            <div className="space-y-3">
              {versions.map((version) => {
                const agentName =
                  version.agentId != null
                    ? agentsById.get(version.agentId)?.name
                    : (version.metadata?.agentName as string | undefined);
                return (
                  <GlassCard key={version.id} className="p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <VersionStatusPill status={version.status} />
                          <MetaPill>{version.source}</MetaPill>
                          {version.model ? <MetaPill>{version.model}</MetaPill> : null}
                        </div>
                        <h3 className="mt-2 text-base font-black text-foreground">
                          {version.name} <span className="text-muted-foreground">v{version.version}</span>
                        </h3>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {agentName ?? version.harnessKey} · {version.adapterType ?? "unknown adapter"}{" "}
                          · {formatDate(version.createdAt)}
                        </p>
                      </div>
                      <code className="rounded-xl border border-border/60 bg-background/60 px-2 py-1 text-[10px] text-muted-foreground">
                        {version.configHash.slice(0, 12)}
                      </code>
                    </div>
                    <details className="mt-3">
                      <summary className="flex cursor-pointer items-center gap-1 text-xs font-bold text-muted-foreground hover:text-foreground">
                        <ChevronRight className="h-3.5 w-3.5" />
                        Inspect frozen config
                      </summary>
                      <pre className="mt-2 max-h-80 overflow-auto rounded-xl border border-border/60 bg-background/70 p-3 text-[10px] leading-relaxed text-foreground/80">
                        {JSON.stringify(version.config, null, 2)}
                      </pre>
                    </details>
                  </GlassCard>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {tab === "suites" ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <SectionHeader
              title="Evaluation suites"
              icon={ClipboardCheck}
              count={suites.length}
              countLabel="suite"
            />
            {canManageMembers ? (
              <Button size="sm" onClick={() => setShowSuite((value) => !value)}>
                <Plus className="mr-2 h-4 w-4" />
                New suite
              </Button>
            ) : (
              <p className="text-xs text-muted-foreground">
                Only owners/admins can edit held-out suites.
              </p>
            )}
          </div>

          {showSuite ? (
            <GlassCard className="p-5">
              <SectionHeader title="Create a held-out eval suite" icon={ClipboardCheck} />
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Name</Label>
                  <Input
                    className="mt-1"
                    value={suiteName}
                    onChange={(event) => setSuiteName(event.target.value)}
                    placeholder="e.g. Kaalvanta repo acceptance"
                  />
                </div>
                <div>
                  <Label>Metric</Label>
                  <Select
                    value={suiteMetric}
                    onValueChange={(value) => setSuiteMetric(value as "pass_rate" | "score")}
                  >
                    <SelectTrigger className="mt-1 w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pass_rate">Pass rate</SelectItem>
                      <SelectItem value="score">Weighted score</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="mt-3">
                <Label>Description</Label>
                <Textarea
                  className="mt-1"
                  rows={2}
                  value={suiteDescription}
                  onChange={(event) => setSuiteDescription(event.target.value)}
                  placeholder="What does success mean for this suite?"
                />
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Baseline score (0–100, optional)</Label>
                  <Input
                    className="mt-1"
                    type="number"
                    min={0}
                    max={100}
                    value={suiteBaseline}
                    onChange={(event) => setSuiteBaseline(event.target.value)}
                    placeholder="e.g. 62"
                  />
                </div>
                <label className="mt-6 flex items-center gap-2 text-xs font-bold text-foreground">
                  <input
                    type="checkbox"
                    checked={suiteHeldOut}
                    onChange={(event) => setSuiteHeldOut(event.target.checked)}
                  />
                  Held out from the optimizer
                </label>
              </div>
              <div className="mt-3">
                <Label>Tasks (JSON array)</Label>
                <Textarea
                  className="mt-1 font-mono text-[11px]"
                  rows={12}
                  value={suiteTasks}
                  onChange={(event) => setSuiteTasks(event.target.value)}
                />
              </div>
              {formError ? (
                <p className="mt-2 text-xs font-semibold text-destructive">{formError}</p>
              ) : null}
              <div className="mt-3 flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setShowSuite(false)}>
                  Cancel
                </Button>
                <Button
                  onClick={() => suiteMutation.mutate()}
                  disabled={!suiteName.trim() || suiteMutation.isPending}
                >
                  {suiteMutation.isPending ? "Creating…" : "Create suite"}
                </Button>
              </div>
            </GlassCard>
          ) : null}

          {suites.length === 0 ? (
            <EmptyState
              icon={ClipboardCheck}
              message="No eval suites. A fixed held-out suite is what keeps SIM from becoming prompt churn."
            />
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {suites.map((suite) => {
                const suiteRuns = runs.filter((run) => run.suiteId === suite.id);
                return (
                  <GlassCard key={suite.id} className="p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-base font-black text-foreground">{suite.name}</h3>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {suite.metric === "pass_rate" ? "Pass rate" : "Weighted score"} ·{" "}
                          {suite.tasks.length} tasks · {suiteRuns.length} runs
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <MetaPill>{suite.heldOut ? "held out" : "visible"}</MetaPill>
                        <span className={cn("text-lg font-black tabular-nums", scoreTone(suite.baselineScore))}>
                          {percent(suite.baselineScore)}
                        </span>
                      </div>
                    </div>
                    {suite.description ? (
                      <p className="mt-2 text-xs text-muted-foreground">{suite.description}</p>
                    ) : null}
                    <div className="mt-3 space-y-1.5">
                      {suite.tasks.slice(0, 4).map((task) => (
                        <div
                          key={task.id}
                          className="rounded-xl border border-border/60 bg-background/40 px-3 py-2"
                        >
                          <p className="text-[11px] font-bold text-foreground">{task.name ?? task.id}</p>
                          <p className="line-clamp-1 text-[10px] text-muted-foreground">
                            {task.prompt}
                          </p>
                        </div>
                      ))}
                      {suite.tasks.length > 4 ? (
                        <p className="text-[10px] font-bold text-muted-foreground">
                          +{suite.tasks.length - 4} more tasks
                        </p>
                      ) : null}
                    </div>
                  </GlassCard>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {tab === "runs" ? (
        <div className="space-y-4">
          <SectionHeader title="Evaluation runs" icon={Gauge} count={runs.length} countLabel="run" />
          {runs.length === 0 ? (
            <EmptyState
              icon={Gauge}
              message="No evaluation runs. Record an evaluation from an edit card to create evidence."
            />
          ) : (
            <GlassCard className="overflow-hidden p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border/70 bg-background/50 text-[10px] uppercase tracking-widest text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3">Run</th>
                      <th className="px-4 py-3">Suite</th>
                      <th className="px-4 py-3">Version</th>
                      <th className="px-4 py-3">Model</th>
                      <th className="px-4 py-3 text-right">Score</th>
                      <th className="px-4 py-3">When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runs.map((run) => {
                      const suite = suites.find((entry) => entry.id === run.suiteId);
                      const version = versionsById.get(run.harnessVersionId);
                      return (
                        <tr key={run.id} className="border-b border-border/50 last:border-0">
                          <td className="px-4 py-3 font-mono text-[10px] text-muted-foreground">
                            {run.id.slice(0, 8)}
                          </td>
                          <td className="px-4 py-3 font-semibold text-foreground">
                            {suite?.name ?? "—"}
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">
                            {version ? `${version.name} v${version.version}` : "—"}
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">{run.model ?? "—"}</td>
                          <td
                            className={cn(
                              "px-4 py-3 text-right font-black tabular-nums",
                              scoreTone(run.score),
                            )}
                          >
                            {percent(run.score)}
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">
                            {formatDateTime(run.createdAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </GlassCard>
          )}
        </div>
      ) : null}

      <GlassCard className="p-5">
        <div className="flex items-start gap-3">
          <div className="rounded-2xl border border-border/60 bg-background/60 p-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h3 className="text-sm font-black text-foreground">Guardrails</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Promotion requires a completed evaluation and a score strictly above baseline.
              Held-out suites are the fixed yardstick. Owners/admins make the final decision;
              agents and operators can propose and evaluate but cannot self-promote.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <MetaPill>
                <CheckCircle2 className="mr-1 h-3 w-3" /> baseline required
              </MetaPill>
              <MetaPill>
                <Bot className="mr-1 h-3 w-3" /> agent can propose
              </MetaPill>
              <MetaPill>
                <ShieldCheck className="mr-1 h-3 w-3" /> human promotes
              </MetaPill>
              <MetaPill>
                <RotateCcw className="mr-1 h-3 w-3" /> rollback is first-class
              </MetaPill>
            </div>
          </div>
        </div>
      </GlassCard>
    </div>
  );
}
