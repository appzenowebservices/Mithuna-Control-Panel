import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  CheckCircle2,
  ClipboardCheck,
  FlaskConical,
  PlayCircle,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import type {
  CompanyPolicy,
  PolicyDecision,
  PolicyEvaluationRecord,
  PolicyException,
  PolicyRule,
  PolicyRuleCheck,
  PolicyStatus,
} from "@paperclipai/shared";
import { POLICY_RULE_CHECKS } from "@paperclipai/shared";
import { useCompany } from "@/context/CompanyContext";
import { useBreadcrumbs } from "@/context/BreadcrumbContext";
import { useToastActions } from "@/context/ToastContext";
import { useCompanyAccess } from "@/hooks/useCompanyAccess";
import { policiesApi } from "@/api/policies";
import { queryKeys } from "@/lib/queryKeys";
import { cn, formatDateTime } from "@/lib/utils";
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

const DECISION_STYLE: Record<PolicyDecision, string> = {
  allow: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  warn: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  block: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
};

const STATUS_STYLE: Record<PolicyStatus, string> = {
  active: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  draft: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  archived: "border-border bg-muted text-muted-foreground",
};

const EXCEPTION_STYLE: Record<string, string> = {
  pending: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  approved: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  rejected: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  consumed: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  expired: "border-border bg-muted text-muted-foreground",
};

function Pill({ label, tone }: { label: string; tone: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-1 text-[10px] font-black uppercase tracking-wider",
        tone,
      )}
    >
      {label}
    </span>
  );
}

function splitList(value: string): string[] {
  return value
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

interface RuleDraft {
  id: string;
  action: string;
  resourceType: string;
  check: PolicyRuleCheck;
  severity: "block" | "warn" | "info";
  message: string;
  paramsText: string;
}

interface PolicyForm {
  key: string;
  title: string;
  description: string;
  category: string;
  scopeActions: string;
  scopeResourceTypes: string;
  scopeAgentIds: string;
  scopeTeamIds: string;
  scopeSkillKeys: string;
  rules: RuleDraft[];
}

function blankRule(): RuleDraft {
  return {
    id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    action: "",
    resourceType: "",
    check: "requires_human_approval",
    severity: "block",
    message: "",
    paramsText: "{}",
  };
}

function blankForm(): PolicyForm {
  return {
    key: "",
    title: "",
    description: "",
    category: "General",
    scopeActions: "",
    scopeResourceTypes: "",
    scopeAgentIds: "",
    scopeTeamIds: "",
    scopeSkillKeys: "",
    rules: [],
  };
}

function policyToForm(policy: CompanyPolicy): PolicyForm {
  return {
    key: policy.key,
    title: policy.title,
    description: policy.description ?? "",
    category: policy.category,
    scopeActions: (policy.scope?.actions ?? []).join(", "),
    scopeResourceTypes: (policy.scope?.resourceTypes ?? []).join(", "),
    scopeAgentIds: (policy.scope?.agentIds ?? []).join(", "),
    scopeTeamIds: (policy.scope?.teamIds ?? []).join(", "),
    scopeSkillKeys: (policy.scope?.skillKeys ?? []).join(", "),
    rules: policy.rules.map((rule) => ({
      id: rule.id,
      action: rule.action ?? "",
      resourceType: rule.resourceType ?? "",
      check: rule.check,
      severity: rule.severity,
      message: rule.message ?? "",
      paramsText: JSON.stringify(rule.params ?? {}, null, 2),
    })),
  };
}

function toRules(form: PolicyForm): PolicyRule[] {
  return form.rules.map((rule) => {
    let params: Record<string, unknown> = {};
    if (rule.paramsText.trim()) {
      const parsed = JSON.parse(rule.paramsText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(`Rule ${rule.check} params must be a JSON object`);
      }
      params = parsed as Record<string, unknown>;
    }
    return {
      id: rule.id,
      action: rule.action.trim() || null,
      resourceType: rule.resourceType.trim() || null,
      check: rule.check,
      severity: rule.severity,
      message: rule.message.trim() || null,
      params,
    };
  });
}

function toScope(form: PolicyForm) {
  return {
    actions: splitList(form.scopeActions),
    resourceTypes: splitList(form.scopeResourceTypes),
    agentIds: splitList(form.scopeAgentIds),
    teamIds: splitList(form.scopeTeamIds),
    skillKeys: splitList(form.scopeSkillKeys),
  };
}

export function PolicyGate() {
  const { selectedCompanyId } = useCompany();
  const { setBreadcrumbs } = useBreadcrumbs();
  const { canManageMembers } = useCompanyAccess(selectedCompanyId);
  const { pushToast } = useToastActions();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<"policies" | "audit" | "exceptions">("policies");
  const [selectedPolicyId, setSelectedPolicyId] = useState("");
  const [form, setForm] = useState<PolicyForm>(blankForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [isNew, setIsNew] = useState(false);

  const [testAction, setTestAction] = useState("agent.dispatch");
  const [testResourceType, setTestResourceType] = useState("agent");
  const [testResourceId, setTestResourceId] = useState("");
  const [testContext, setTestContext] = useState("{}");
  const [testResult, setTestResult] = useState<PolicyEvaluationRecord | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const [exceptionPolicyId, setExceptionPolicyId] = useState("");
  const [exceptionAction, setExceptionAction] = useState("agent.dispatch");
  const [exceptionResourceType, setExceptionResourceType] = useState("agent");
  const [exceptionResourceId, setExceptionResourceId] = useState("");
  const [exceptionReason, setExceptionReason] = useState("");
  const [exceptionNote, setExceptionNote] = useState<Record<string, string>>({});

  useEffect(() => {
    setBreadcrumbs([{ label: "Policy Gate" }]);
  }, [setBreadcrumbs]);

  const { data: overview, isLoading } = useQuery({
    queryKey: queryKeys.policies.overview(selectedCompanyId!),
    queryFn: () => policiesApi.overview(selectedCompanyId!),
    enabled: !!selectedCompanyId,
  });

  const policies = overview?.policies ?? [];
  const evaluations = overview?.evaluations ?? [];
  const exceptions = overview?.exceptions ?? [];
  const selectedPolicy = policies.find((policy) => policy.id === selectedPolicyId) ?? null;

  useEffect(() => {
    if (!selectedPolicyId && policies[0]) {
      setSelectedPolicyId(policies[0].id);
    }
  }, [policies, selectedPolicyId]);

  useEffect(() => {
    if (selectedPolicy && !isNew) {
      setForm(policyToForm(selectedPolicy));
      setFormError(null);
    }
  }, [selectedPolicy, isNew]);

  const activePolicies = useMemo(
    () => policies.filter((policy) => policy.status === "active"),
    [policies],
  );

  const invalidate = () => {
    if (!selectedCompanyId) return;
    void queryClient.invalidateQueries({
      queryKey: queryKeys.policies.overview(selectedCompanyId),
    });
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!selectedCompanyId) throw new Error("Select a company first");
      let rules: PolicyRule[];
      try {
        rules = toRules(form);
      } catch (error) {
        throw new Error(error instanceof Error ? error.message : "Invalid rule params JSON");
      }
      if (!form.title.trim()) throw new Error("Policy title is required");
      if (isNew) {
        if (!form.key.trim()) throw new Error("Policy key is required");
        return policiesApi.create(selectedCompanyId, {
          key: form.key.trim(),
          title: form.title.trim(),
          description: form.description.trim() || null,
          category: form.category.trim() || "General",
          scope: toScope(form),
          rules,
        });
      }
      if (!selectedPolicy) throw new Error("Select a policy first");
      return policiesApi.update(selectedCompanyId, selectedPolicy.id, {
        title: form.title.trim(),
        description: form.description.trim() || null,
        category: form.category.trim() || "General",
        scope: toScope(form),
        rules,
      });
    },
    onSuccess: (policy) => {
      pushToast({ title: `Saved policy ${policy.key}`, tone: "success" });
      setIsNew(false);
      setSelectedPolicyId(policy.id);
      setFormError(null);
      invalidate();
    },
    onError: (error: Error) => setFormError(error.message),
  });

  const statusMutation = useMutation({
    mutationFn: (action: "activate" | "archive") => {
      if (!selectedCompanyId || !selectedPolicy) throw new Error("Select a policy first");
      return action === "activate"
        ? policiesApi.activate(selectedCompanyId, selectedPolicy.id)
        : policiesApi.archive(selectedCompanyId, selectedPolicy.id);
    },
    onSuccess: (policy, action) => {
      pushToast({
        title: `${action === "activate" ? "Activated" : "Archived"} ${policy.key}`,
        tone: action === "activate" ? "success" : "info",
      });
      invalidate();
    },
    onError: (error: Error) => pushToast({ title: error.message, tone: "error" }),
  });

  const evaluateMutation = useMutation({
    mutationFn: async () => {
      if (!selectedCompanyId) throw new Error("Select a company first");
      let context: Record<string, unknown> = {};
      if (testContext.trim()) {
        const parsed = JSON.parse(testContext);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new Error("Context must be a JSON object");
        }
        context = parsed as Record<string, unknown>;
      }
      return policiesApi.evaluate(selectedCompanyId, {
        action: testAction.trim(),
        resourceType: testResourceType.trim(),
        resourceId: testResourceId.trim() || null,
        context,
        persist: false,
      });
    },
    onSuccess: (result) => {
      setTestResult(result);
      setTestError(null);
    },
    onError: (error: Error) => {
      setTestResult(null);
      setTestError(error.message);
    },
  });

  const exceptionMutation = useMutation({
    mutationFn: () => {
      if (!selectedCompanyId) throw new Error("Select a company first");
      if (!exceptionPolicyId) throw new Error("Choose the blocked policy");
      if (!exceptionReason.trim()) throw new Error("Explain why the exception is needed");
      return policiesApi.requestException(selectedCompanyId, {
        policyId: exceptionPolicyId,
        action: exceptionAction.trim(),
        resourceType: exceptionResourceType.trim(),
        resourceId: exceptionResourceId.trim() || null,
        reason: exceptionReason.trim(),
      });
    },
    onSuccess: (exception) => {
      pushToast({ title: "Exception requested", tone: "success" });
      setExceptionReason("");
      setTab("exceptions");
      invalidate();
      setExceptionPolicyId(exception.policyId);
    },
    onError: (error: Error) => pushToast({ title: error.message, tone: "error" }),
  });

  const decideExceptionMutation = useMutation({
    mutationFn: ({
      exception,
      decision,
    }: {
      exception: PolicyException;
      decision: "approve" | "reject";
    }) => {
      if (!selectedCompanyId) throw new Error("Select a company first");
      return decision === "approve"
        ? policiesApi.approveException(selectedCompanyId, exception.id, exceptionNote[exception.id] || null)
        : policiesApi.rejectException(selectedCompanyId, exception.id, exceptionNote[exception.id] || null);
    },
    onSuccess: (_exception, variables) => {
      pushToast({
        title: `Exception ${variables.decision === "approve" ? "approved" : "rejected"}`,
        tone: variables.decision === "approve" ? "success" : "info",
      });
      invalidate();
    },
    onError: (error: Error) => pushToast({ title: error.message, tone: "error" }),
  });

  if (isLoading || !selectedCompanyId) {
    return <PageSkeleton />;
  }

  const canManage = canManageMembers;

  return (
    <div className="space-y-6">
      <PageHeader
        icon={ShieldCheck}
        title="Policy Gate"
        description="Server-enforced company policy: allow, warn, or block before the action reaches the executor."
        actions={
          canManage ? (
            <Button
              onClick={() => {
                setIsNew(true);
                setSelectedPolicyId("");
                setForm(blankForm());
                setTab("policies");
              }}
            >
              <Plus className="mr-2 h-4 w-4" />
              New policy
            </Button>
          ) : (
            <MetaPill>Read-only</MetaPill>
          )
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatCell label="Active" value={overview?.stats.active ?? 0} />
        <StatCell label="Draft" value={overview?.stats.draft ?? 0} />
        <StatCell label="Archived" value={overview?.stats.archived ?? 0} />
        <StatCell label="Recent blocks" value={overview?.stats.blocked ?? 0} />
        <StatCell label="Recent warns" value={overview?.stats.warned ?? 0} />
        <StatCell label="Pending exceptions" value={overview?.stats.pendingExceptions ?? 0} />
      </div>

      <div className="flex flex-wrap gap-1 rounded-2xl border border-border/70 bg-card/60 p-1">
        {(
          [
            ["policies", "Policies", ShieldCheck],
            ["audit", "Decision audit", ClipboardCheck],
            ["exceptions", "Exceptions", ShieldAlert],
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

      {tab === "policies" ? (
        <div className="grid gap-5 xl:grid-cols-[360px_minmax(0,1fr)]">
          <div className="space-y-3">
            <SectionHeader title="Company policies" icon={ShieldCheck} count={policies.length} countLabel="policy" />
            {policies.length === 0 ? (
              <EmptyState
                icon={ShieldCheck}
                message="No policies yet. Create one to gate goal/issue creation, agent dispatch, artifact transitions, or harness promotion."
              />
            ) : (
              policies.map((policy) => (
                <button
                  key={policy.id}
                  type="button"
                  onClick={() => {
                    setIsNew(false);
                    setSelectedPolicyId(policy.id);
                    setForm(policyToForm(policy));
                  }}
                  className={cn(
                    "w-full rounded-2xl border p-4 text-left transition-colors",
                    selectedPolicyId === policy.id
                      ? "border-primary/40 bg-primary/5"
                      : "border-border/70 bg-card/60 hover:border-primary/30",
                  )}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill label={policy.status} tone={STATUS_STYLE[policy.status]} />
                    <MetaPill>v{policy.version}</MetaPill>
                    <MetaPill>{policy.rules.length} rules</MetaPill>
                  </div>
                  <p className="mt-2 text-sm font-black text-foreground">{policy.title}</p>
                  <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">{policy.key}</p>
                  {policy.scope?.actions?.length ? (
                    <p className="mt-2 line-clamp-2 text-[10px] font-semibold text-muted-foreground">
                      {policy.scope.actions.join(", ")}
                    </p>
                  ) : null}
                </button>
              ))
            )}
          </div>

          <div className="space-y-5">
            <GlassCard className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <SectionHeader
                  title={isNew ? "New policy" : selectedPolicy ? selectedPolicy.title : "Policy editor"}
                  icon={FlaskConical}
                />
                {!isNew && selectedPolicy ? (
                  <div className="flex flex-wrap gap-2">
                    {selectedPolicy.status !== "active" ? (
                      <Button
                        size="sm"
                        onClick={() => statusMutation.mutate("activate")}
                        disabled={!canManage || statusMutation.isPending}
                      >
                        <CheckCircle2 className="mr-2 h-4 w-4" />
                        Activate
                      </Button>
                    ) : null}
                    {selectedPolicy.status !== "archived" ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => statusMutation.mutate("archive")}
                        disabled={!canManage || statusMutation.isPending}
                      >
                        <Archive className="mr-2 h-4 w-4" />
                        Archive
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Key</Label>
                  <Input
                    className="mt-1 font-mono"
                    value={form.key}
                    disabled={!isNew}
                    onChange={(event) => setForm((current) => ({ ...current, key: event.target.value }))}
                    placeholder="no-harness-promotion-without-eval"
                  />
                </div>
                <div>
                  <Label>Category</Label>
                  <Input
                    className="mt-1"
                    value={form.category}
                    onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
                    placeholder="Grounding"
                  />
                </div>
              </div>

              <div className="mt-3">
                <Label>Title</Label>
                <Input
                  className="mt-1"
                  value={form.title}
                  onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                  placeholder="No harness promotion without an evaluated gain"
                />
              </div>

              <div className="mt-3">
                <Label>Description</Label>
                <Textarea
                  className="mt-1"
                  rows={2}
                  value={form.description}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, description: event.target.value }))
                  }
                  placeholder="What this policy protects and why it exists."
                />
              </div>

              <div className="mt-4 rounded-2xl border border-border/60 bg-background/40 p-3">
                <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                  Scope
                </p>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label>Actions</Label>
                    <Input
                      className="mt-1"
                      value={form.scopeActions}
                      onChange={(event) =>
                        setForm((current) => ({ ...current, scopeActions: event.target.value }))
                      }
                      placeholder="goal.create, issue.create, agent.dispatch, artifact.transition, harness.promote"
                    />
                  </div>
                  <div>
                    <Label>Resource types</Label>
                    <Input
                      className="mt-1"
                      value={form.scopeResourceTypes}
                      onChange={(event) =>
                        setForm((current) => ({ ...current, scopeResourceTypes: event.target.value }))
                      }
                      placeholder="agent, document, work_product, harness_edit"
                    />
                  </div>
                  <div>
                    <Label>Agent IDs</Label>
                    <Input
                      className="mt-1 font-mono"
                      value={form.scopeAgentIds}
                      onChange={(event) =>
                        setForm((current) => ({ ...current, scopeAgentIds: event.target.value }))
                      }
                      placeholder="comma separated"
                    />
                  </div>
                  <div>
                    <Label>Team IDs</Label>
                    <Input
                      className="mt-1 font-mono"
                      value={form.scopeTeamIds}
                      onChange={(event) =>
                        setForm((current) => ({ ...current, scopeTeamIds: event.target.value }))
                      }
                      placeholder="comma separated"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Label>Skill keys</Label>
                    <Input
                      className="mt-1"
                      value={form.scopeSkillKeys}
                      onChange={(event) =>
                        setForm((current) => ({ ...current, scopeSkillKeys: event.target.value }))
                      }
                      placeholder="comma separated"
                    />
                  </div>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between gap-3">
                <SectionHeader title="Rules" icon={ClipboardCheck} count={form.rules.length} countLabel="rule" />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setForm((current) => ({ ...current, rules: [...current.rules, blankRule()] }))
                  }
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Add rule
                </Button>
              </div>

              <div className="mt-3 space-y-3">
                {form.rules.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border/70 bg-background/30 p-4 text-xs text-muted-foreground">
                    No rules yet. Add one; an active policy with no rules is a no-op.
                  </div>
                ) : null}
                {form.rules.map((rule, index) => (
                  <div key={rule.id} className="rounded-2xl border border-border/60 bg-background/40 p-3">
                    <div className="grid gap-2 sm:grid-cols-4">
                      <div>
                        <Label>Check</Label>
                        <Select
                          value={rule.check}
                          onValueChange={(value) =>
                            setForm((current) => ({
                              ...current,
                              rules: current.rules.map((entry, ruleIndex) =>
                                ruleIndex === index
                                  ? { ...entry, check: value as PolicyRuleCheck }
                                  : entry,
                              ),
                            }))
                          }
                        >
                          <SelectTrigger className="mt-1 w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {POLICY_RULE_CHECKS.map((check) => (
                              <SelectItem key={check} value={check}>
                                {check}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label>Severity</Label>
                        <Select
                          value={rule.severity}
                          onValueChange={(value) =>
                            setForm((current) => ({
                              ...current,
                              rules: current.rules.map((entry, ruleIndex) =>
                                ruleIndex === index
                                  ? { ...entry, severity: value as RuleDraft["severity"] }
                                  : entry,
                              ),
                            }))
                          }
                        >
                          <SelectTrigger className="mt-1 w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="block">block</SelectItem>
                            <SelectItem value="warn">warn</SelectItem>
                            <SelectItem value="info">info</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label>Action</Label>
                        <Input
                          className="mt-1 font-mono text-[11px]"
                          value={rule.action}
                          onChange={(event) =>
                            setForm((current) => ({
                              ...current,
                              rules: current.rules.map((entry, ruleIndex) =>
                                ruleIndex === index ? { ...entry, action: event.target.value } : entry,
                              ),
                            }))
                          }
                          placeholder="any"
                        />
                      </div>
                      <div>
                        <Label>Resource type</Label>
                        <Input
                          className="mt-1 font-mono text-[11px]"
                          value={rule.resourceType}
                          onChange={(event) =>
                            setForm((current) => ({
                              ...current,
                              rules: current.rules.map((entry, ruleIndex) =>
                                ruleIndex === index
                                  ? { ...entry, resourceType: event.target.value }
                                  : entry,
                              ),
                            }))
                          }
                          placeholder="any"
                        />
                      </div>
                    </div>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      <div>
                        <Label>Params (JSON)</Label>
                        <Textarea
                          className="mt-1 font-mono text-[10px]"
                          rows={4}
                          value={rule.paramsText}
                          onChange={(event) =>
                            setForm((current) => ({
                              ...current,
                              rules: current.rules.map((entry, ruleIndex) =>
                                ruleIndex === index
                                  ? { ...entry, paramsText: event.target.value }
                                  : entry,
                              ),
                            }))
                          }
                        />
                      </div>
                      <div>
                        <Label>Message</Label>
                        <Textarea
                          className="mt-1"
                          rows={4}
                          value={rule.message}
                          onChange={(event) =>
                            setForm((current) => ({
                              ...current,
                              rules: current.rules.map((entry, ruleIndex) =>
                                ruleIndex === index ? { ...entry, message: event.target.value } : entry,
                              ),
                            }))
                          }
                          placeholder="Why this action is blocked."
                        />
                      </div>
                    </div>
                    <div className="mt-2 flex justify-end">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setForm((current) => ({
                            ...current,
                            rules: current.rules.filter((_, ruleIndex) => ruleIndex !== index),
                          }))
                        }
                      >
                        <Trash2 className="mr-2 h-3.5 w-3.5" />
                        Remove
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              {formError ? (
                <p className="mt-3 text-xs font-semibold text-destructive">{formError}</p>
              ) : null}

              <div className="mt-4 flex justify-end gap-2">
                {isNew ? (
                  <Button variant="ghost" onClick={() => setIsNew(false)}>
                    Cancel
                  </Button>
                ) : null}
                <Button
                  onClick={() => saveMutation.mutate()}
                  disabled={!canManage || saveMutation.isPending}
                >
                  {saveMutation.isPending ? "Saving…" : isNew ? "Create policy" : "Save policy"}
                </Button>
              </div>
            </GlassCard>

            <GlassCard className="p-5">
              <SectionHeader title="Test the gate" icon={PlayCircle} />
              <p className="mt-1 text-xs text-muted-foreground">
                Dry run only. Nothing is recorded, and no action is executed.
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <div>
                  <Label>Action</Label>
                  <Input
                    className="mt-1"
                    value={testAction}
                    onChange={(event) => setTestAction(event.target.value)}
                  />
                </div>
                <div>
                  <Label>Resource type</Label>
                  <Input
                    className="mt-1"
                    value={testResourceType}
                    onChange={(event) => setTestResourceType(event.target.value)}
                  />
                </div>
                <div>
                  <Label>Resource ID</Label>
                  <Input
                    className="mt-1"
                    value={testResourceId}
                    onChange={(event) => setTestResourceId(event.target.value)}
                  />
                </div>
              </div>
              <div className="mt-3">
                <Label>Context (JSON)</Label>
                <Textarea
                  className="mt-1 font-mono text-[11px]"
                  rows={6}
                  value={testContext}
                  onChange={(event) => setTestContext(event.target.value)}
                  placeholder='{"humanApproved": false, "model": "gpt-5.2"}'
                />
              </div>
              <div className="mt-3 flex justify-end">
                <Button
                  variant="outline"
                  onClick={() => evaluateMutation.mutate()}
                  disabled={evaluateMutation.isPending || !testAction.trim()}
                >
                  <PlayCircle className="mr-2 h-4 w-4" />
                  {evaluateMutation.isPending ? "Evaluating…" : "Evaluate"}
                </Button>
              </div>
              {testError ? (
                <p className="mt-2 text-xs font-semibold text-destructive">{testError}</p>
              ) : null}
              {testResult ? (
                <div className="mt-3 rounded-2xl border border-border/60 bg-background/50 p-3">
                  <div className="flex items-center gap-2">
                    <Pill label={testResult.decision} tone={DECISION_STYLE[testResult.decision]} />
                    <MetaPill>{testResult.evaluatedRules} rules evaluated</MetaPill>
                    <MetaPill>{testResult.policies} policies</MetaPill>
                  </div>
                  <p className="mt-2 text-[11px] text-muted-foreground">{testResult.note}</p>
                  {testResult.findings.length > 0 ? (
                    <div className="mt-2 space-y-2">
                      {testResult.findings.map((finding) => (
                        <div
                          key={`${finding.policyId}:${finding.ruleId}`}
                          className="rounded-xl border border-border/60 bg-card/60 p-2.5"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <Pill label={finding.severity} tone={DECISION_STYLE[finding.severity === "block" ? "block" : finding.severity === "warn" ? "warn" : "allow"]} />
                            <span className="text-[10px] font-bold text-muted-foreground">
                              {finding.policyKey} · {finding.ruleCheck}
                            </span>
                          </div>
                          <p className="mt-1 text-xs font-semibold text-foreground">{finding.message}</p>
                          <p className="mt-0.5 text-[10px] text-muted-foreground">{finding.evidence}</p>
                          {canManage ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="mt-1 h-7 px-2 text-[10px]"
                              onClick={() => {
                                setExceptionPolicyId(finding.policyId);
                                setExceptionAction(testAction);
                                setExceptionResourceType(testResourceType);
                                setExceptionResourceId(testResourceId);
                                setTab("exceptions");
                              }}
                            >
                              Request exception
                            </Button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </GlassCard>
          </div>
        </div>
      ) : null}

      {tab === "audit" ? (
        <div className="space-y-4">
          <SectionHeader title="Decision audit" icon={ClipboardCheck} count={evaluations.length} countLabel="decision" />
          {evaluations.length === 0 ? (
            <EmptyState
              icon={ClipboardCheck}
              message="No policy decisions recorded yet. The gate records every enforcement check once a policy is active."
            />
          ) : (
            <div className="space-y-2">
              {evaluations.map((evaluation) => (
                <GlassCard key={evaluation.id ?? `${evaluation.createdAt}-${evaluation.action}`} className="p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill
                      label={evaluation.decision}
                      tone={DECISION_STYLE[evaluation.decision]}
                    />
                    <MetaPill>{evaluation.action}</MetaPill>
                    <MetaPill>{evaluation.resourceType}</MetaPill>
                    <span className="ml-auto text-[10px] font-bold text-muted-foreground">
                      {formatDateTime(evaluation.createdAt)}
                    </span>
                  </div>
                  <p className="mt-2 text-xs font-semibold text-foreground">
                    {evaluation.actorType}:{evaluation.actorId}
                    {evaluation.resourceId ? ` · ${evaluation.resourceId}` : ""}
                  </p>
                  {evaluation.findings.length > 0 ? (
                    <div className="mt-2 space-y-1">
                      {evaluation.findings.map((finding) => (
                        <p
                          key={`${finding.policyId}:${finding.ruleId}`}
                          className="text-[11px] text-muted-foreground"
                        >
                          <span className="font-bold text-foreground">{finding.policyKey}</span>{" "}
                          {finding.message} <span className="italic">({finding.evidence})</span>
                        </p>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      All matched rules passed.
                    </p>
                  )}
                </GlassCard>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {tab === "exceptions" ? (
        <div className="grid gap-5 xl:grid-cols-[380px_minmax(0,1fr)]">
          <GlassCard className="p-5">
            <SectionHeader title="Request exception" icon={ShieldAlert} />
            <p className="mt-1 text-xs text-muted-foreground">
              Exceptions are time-bound, human-approved, and consumed on use.
            </p>
            <div className="mt-3 space-y-3">
              <div>
                <Label>Blocked policy</Label>
                <Select value={exceptionPolicyId} onValueChange={setExceptionPolicyId}>
                  <SelectTrigger className="mt-1 w-full">
                    <SelectValue placeholder="Choose a policy" />
                  </SelectTrigger>
                  <SelectContent>
                    {activePolicies.map((policy) => (
                      <SelectItem key={policy.id} value={policy.id}>
                        {policy.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <Label>Action</Label>
                  <Input
                    className="mt-1"
                    value={exceptionAction}
                    onChange={(event) => setExceptionAction(event.target.value)}
                  />
                </div>
                <div>
                  <Label>Resource type</Label>
                  <Input
                    className="mt-1"
                    value={exceptionResourceType}
                    onChange={(event) => setExceptionResourceType(event.target.value)}
                  />
                </div>
              </div>
              <div>
                <Label>Resource ID</Label>
                <Input
                  className="mt-1 font-mono"
                  value={exceptionResourceId}
                  onChange={(event) => setExceptionResourceId(event.target.value)}
                  placeholder="optional; blank = any resource of this type"
                />
              </div>
              <div>
                <Label>Reason</Label>
                <Textarea
                  className="mt-1"
                  rows={4}
                  value={exceptionReason}
                  onChange={(event) => setExceptionReason(event.target.value)}
                  placeholder="Why must this blocked action proceed?"
                />
              </div>
              <Button
                className="w-full"
                onClick={() => exceptionMutation.mutate()}
                disabled={!canManage || exceptionMutation.isPending}
              >
                {exceptionMutation.isPending ? "Requesting…" : "Request exception"}
              </Button>
            </div>
          </GlassCard>

          <div className="space-y-3">
            <SectionHeader title="Exception queue" icon={ShieldAlert} count={exceptions.length} countLabel="exception" />
            {exceptions.length === 0 ? (
              <EmptyState
                icon={ShieldAlert}
                message="No exceptions requested. Blocked actions return a policy finding with a request path."
              />
            ) : (
              exceptions.map((exception) => (
                <GlassCard key={exception.id} className="p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill
                      label={exception.status}
                      tone={EXCEPTION_STYLE[exception.status] ?? EXCEPTION_STYLE.pending}
                    />
                    <MetaPill>{exception.action}</MetaPill>
                    <MetaPill>{exception.resourceType}</MetaPill>
                    <span className="ml-auto text-[10px] font-bold text-muted-foreground">
                      {formatDateTime(exception.createdAt)}
                    </span>
                  </div>
                  <p className="mt-2 text-xs font-semibold text-foreground">{exception.reason}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    {exception.resourceId ?? "any resource"} · expires{" "}
                    {exception.expiresAt ? formatDateTime(exception.expiresAt) : "—"}
                  </p>
                  {exception.decisionNote ? (
                    <p className="mt-1 text-[11px] italic text-muted-foreground">
                      “{exception.decisionNote}”
                    </p>
                  ) : null}
                  {exception.status === "pending" && canManage ? (
                    <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                      <Input
                        value={exceptionNote[exception.id] ?? ""}
                        onChange={(event) =>
                          setExceptionNote((current) => ({
                            ...current,
                            [exception.id]: event.target.value,
                          }))
                        }
                        placeholder="Decision note"
                      />
                      <div className="flex gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            decideExceptionMutation.mutate({ exception, decision: "reject" })
                          }
                          disabled={decideExceptionMutation.isPending}
                        >
                          <XCircle className="mr-2 h-4 w-4" />
                          Reject
                        </Button>
                        <Button
                          size="sm"
                          onClick={() =>
                            decideExceptionMutation.mutate({ exception, decision: "approve" })
                          }
                          disabled={decideExceptionMutation.isPending}
                        >
                          <CheckCircle2 className="mr-2 h-4 w-4" />
                          Approve
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </GlassCard>
              ))
            )}
          </div>
        </div>
      ) : null}

      <GlassCard className="p-5">
        <div className="flex items-start gap-3">
          <div className="rounded-2xl border border-border/60 bg-background/60 p-2">
            <RefreshCw className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h3 className="text-sm font-black text-foreground">What this gate actually does</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Policies are evaluated server-side before goal and issue creation, agent dispatch,
              artifact transitions, and harness promotion. A block returns 403 and cannot be
              bypassed by rewriting the prompt. Only owners/admins can edit policies or approve
              exceptions.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <MetaPill>goal.create</MetaPill>
              <MetaPill>issue.create</MetaPill>
              <MetaPill>agent.dispatch</MetaPill>
              <MetaPill>artifact.transition</MetaPill>
              <MetaPill>harness.promote</MetaPill>
            </div>
          </div>
        </div>
      </GlassCard>
    </div>
  );
}
