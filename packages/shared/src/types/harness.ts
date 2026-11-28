export const HARNESS_VERSION_STATUSES = [
  "draft",
  "active",
  "superseded",
  "archived",
] as const;
export type HarnessVersionStatus = (typeof HARNESS_VERSION_STATUSES)[number];

export const HARNESS_VERSION_SOURCES = ["snapshot", "manual", "import"] as const;
export type HarnessVersionSource = (typeof HARNESS_VERSION_SOURCES)[number];

export const HARNESS_EDIT_STATUSES = [
  "proposed",
  "evaluating",
  "promoted",
  "reverted",
  "rejected",
] as const;
export type HarnessEditStatus = (typeof HARNESS_EDIT_STATUSES)[number];

export const HARNESS_EVAL_METRICS = ["pass_rate", "score"] as const;
export type HarnessEvalMetric = (typeof HARNESS_EVAL_METRICS)[number];

export const HARNESS_EVAL_RUN_STATUSES = [
  "queued",
  "running",
  "completed",
  "failed",
] as const;
export type HarnessEvalRunStatus = (typeof HARNESS_EVAL_RUN_STATUSES)[number];

export interface HarnessEvalTask {
  id: string;
  name?: string;
  prompt: string;
  weight?: number;
}

export interface HarnessEvidence {
  runIds?: string[];
  issueIds?: string[];
  artifactIds?: string[];
  notes?: string[];
}

export interface HarnessVersion {
  id: string;
  companyId: string;
  agentId: string | null;
  harnessKey: string;
  name: string;
  version: number;
  parentVersionId: string | null;
  model: string | null;
  adapterType: string | null;
  config: Record<string, unknown>;
  configHash: string;
  status: HarnessVersionStatus;
  source: HarnessVersionSource;
  metadata: Record<string, unknown> | null;
  createdByUserId: string | null;
  createdByAgentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HarnessEdit {
  id: string;
  companyId: string;
  harnessKey: string;
  candidateVersionId: string;
  baselineVersionId: string | null;
  title: string;
  rootCause: string;
  rationale: string;
  predictedOutcome: string;
  observedOutcome: string | null;
  model: string | null;
  taskContext: string | null;
  evidence: HarnessEvidence;
  status: HarnessEditStatus;
  decisionNote: string | null;
  proposedByUserId: string | null;
  proposedByAgentId: string | null;
  decidedByUserId: string | null;
  decidedByAgentId: string | null;
  decidedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HarnessEvalSuite {
  id: string;
  companyId: string;
  name: string;
  description: string | null;
  metric: HarnessEvalMetric;
  heldOut: boolean;
  tasks: HarnessEvalTask[];
  baselineScore: number | null;
  status: "active" | "archived";
  createdByUserId: string | null;
  createdByAgentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HarnessEvalRun {
  id: string;
  companyId: string;
  suiteId: string;
  harnessVersionId: string;
  editId: string | null;
  model: string | null;
  status: HarnessEvalRunStatus;
  score: number | null;
  taskResults: Array<{
    taskId: string;
    passed?: boolean;
    score?: number;
    notes?: string;
  }>;
  summary: string | null;
  error: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdByUserId: string | null;
  createdByAgentId: string | null;
  createdAt: string;
}

export interface HarnessOverview {
  versions: HarnessVersion[];
  edits: HarnessEdit[];
  suites: HarnessEvalSuite[];
  runs: HarnessEvalRun[];
  stats: {
    activeVersions: number;
    openEdits: number;
    promotedEdits: number;
    totalRuns: number;
    lastPromotionAt: string | null;
  };
}
