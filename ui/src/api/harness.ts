import type {
  HarnessEdit,
  HarnessEditStatus,
  HarnessEvalRun,
  HarnessEvalSuite,
  HarnessOverview,
  HarnessVersion,
} from "@paperclipai/shared";
import { api } from "./client";

export interface HarnessEvidenceInput {
  runIds?: string[];
  issueIds?: string[];
  artifactIds?: string[];
  notes?: string[];
}

export const harnessApi = {
  overview: (companyId: string) =>
    api.get<HarnessOverview>(`/companies/${companyId}/harness/overview`),

  listVersions: (companyId: string, filters: { agentId?: string; harnessKey?: string } = {}) => {
    const params = new URLSearchParams();
    if (filters.agentId) params.set("agentId", filters.agentId);
    if (filters.harnessKey) params.set("harnessKey", filters.harnessKey);
    const query = params.toString();
    return api.get<HarnessVersion[]>(
      `/companies/${companyId}/harness/versions${query ? `?${query}` : ""}`,
    );
  },

  snapshotVersion: (
    companyId: string,
    data: { agentId: string; name?: string; model?: string | null },
  ) => api.post<HarnessVersion>(`/companies/${companyId}/harness/versions/snapshot`, data),

  createCandidate: (
    companyId: string,
    data: {
      parentVersionId: string;
      name?: string;
      model?: string | null;
      config: Record<string, unknown>;
    },
  ) => api.post<HarnessVersion>(`/companies/${companyId}/harness/versions`, data),

  listEdits: (
    companyId: string,
    filters: { status?: HarnessEditStatus; harnessKey?: string } = {},
  ) => {
    const params = new URLSearchParams();
    if (filters.status) params.set("status", filters.status);
    if (filters.harnessKey) params.set("harnessKey", filters.harnessKey);
    const query = params.toString();
    return api.get<HarnessEdit[]>(
      `/companies/${companyId}/harness/edits${query ? `?${query}` : ""}`,
    );
  },

  getEdit: (companyId: string, editId: string) =>
    api.get<{
      edit: HarnessEdit;
      latestRun: HarnessEvalRun | null;
      baselineVersion: HarnessVersion | null;
      baselineScore: { score: number | null; source: string } | null;
    }>(`/companies/${companyId}/harness/edits/${editId}`),

  proposeEdit: (
    companyId: string,
    data: {
      candidateVersionId: string;
      baselineVersionId?: string | null;
      title: string;
      rootCause: string;
      rationale: string;
      predictedOutcome: string;
      model?: string | null;
      taskContext?: string | null;
      evidence?: HarnessEvidenceInput;
    },
  ) => api.post<HarnessEdit>(`/companies/${companyId}/harness/edits`, data),

  evaluate: (
    companyId: string,
    editId: string,
    data: {
      suiteId: string;
      model?: string | null;
      results: Array<{
        taskId: string;
        passed?: boolean;
        score?: number;
        notes?: string;
      }>;
      summary?: string | null;
    },
  ) => api.post<HarnessEvalRun>(`/companies/${companyId}/harness/edits/${editId}/evaluate`, data),

  promote: (companyId: string, editId: string, note?: string | null) =>
    api.post<HarnessEdit>(`/companies/${companyId}/harness/edits/${editId}/promote`, { note }),

  revert: (companyId: string, editId: string, note?: string | null) =>
    api.post<HarnessEdit>(`/companies/${companyId}/harness/edits/${editId}/revert`, { note }),

  reject: (companyId: string, editId: string, note?: string | null) =>
    api.post<HarnessEdit>(`/companies/${companyId}/harness/edits/${editId}/reject`, { note }),

  listSuites: (companyId: string) =>
    api.get<HarnessEvalSuite[]>(`/companies/${companyId}/harness/suites`),

  getSuite: (companyId: string, suiteId: string) =>
    api.get<HarnessEvalSuite>(`/companies/${companyId}/harness/suites/${suiteId}`),

  createSuite: (
    companyId: string,
    data: {
      name: string;
      description?: string | null;
      metric: "pass_rate" | "score";
      heldOut: boolean;
      tasks: Array<{ id: string; name?: string; prompt: string; weight?: number }>;
      baselineScore?: number | null;
    },
  ) => api.post<HarnessEvalSuite>(`/companies/${companyId}/harness/suites`, data),

  listRuns: (companyId: string) =>
    api.get<HarnessEvalRun[]>(`/companies/${companyId}/harness/runs`),
};
