import type {
  CompanyPolicy,
  PolicyEvaluationRecord,
  PolicyException,
  PolicyOverview,
  PolicyRule,
  PolicyScope,
  PolicyStatus,
} from "@paperclipai/shared";
import { api } from "./client";

export interface PolicyEvaluationRequest {
  action: string;
  resourceType: string;
  resourceId?: string | null;
  context?: Record<string, unknown>;
  persist?: boolean;
}

export const policiesApi = {
  overview: (companyId: string) =>
    api.get<PolicyOverview>(`/companies/${companyId}/policies/overview`),

  list: (companyId: string, status?: PolicyStatus) => {
    const query = status ? `?status=${status}` : "";
    return api.get<CompanyPolicy[]>(`/companies/${companyId}/policies${query}`);
  },

  get: (companyId: string, policyId: string) =>
    api.get<CompanyPolicy>(`/companies/${companyId}/policies/${policyId}`),

  create: (
    companyId: string,
    data: {
      key: string;
      title: string;
      description?: string | null;
      category?: string;
      scope?: PolicyScope;
      rules?: PolicyRule[];
      effectiveAt?: string | null;
      ownerUserId?: string | null;
    },
  ) => api.post<CompanyPolicy>(`/companies/${companyId}/policies`, data),

  update: (
    companyId: string,
    policyId: string,
    data: {
      title?: string;
      description?: string | null;
      category?: string;
      scope?: PolicyScope;
      rules?: PolicyRule[];
      effectiveAt?: string | null;
      ownerUserId?: string | null;
    },
  ) => api.patch<CompanyPolicy>(`/companies/${companyId}/policies/${policyId}`, data),

  activate: (companyId: string, policyId: string) =>
    api.post<CompanyPolicy>(`/companies/${companyId}/policies/${policyId}/activate`, {}),

  archive: (companyId: string, policyId: string) =>
    api.post<CompanyPolicy>(`/companies/${companyId}/policies/${policyId}/archive`, {}),

  evaluate: (companyId: string, data: PolicyEvaluationRequest) =>
    api.post<PolicyEvaluationRecord>(`/companies/${companyId}/policies/evaluate`, data),

  evaluations: (companyId: string, filters: { decision?: string; limit?: number } = {}) => {
    const params = new URLSearchParams();
    if (filters.decision) params.set("decision", filters.decision);
    if (filters.limit) params.set("limit", String(filters.limit));
    const query = params.toString();
    return api.get<PolicyEvaluationRecord[]>(
      `/companies/${companyId}/policies/evaluations${query ? `?${query}` : ""}`,
    );
  },

  exceptions: (companyId: string, status?: string) => {
    const query = status ? `?status=${status}` : "";
    return api.get<PolicyException[]>(`/companies/${companyId}/policies/exceptions${query}`);
  },

  requestException: (
    companyId: string,
    data: {
      policyId: string;
      action: string;
      resourceType: string;
      resourceId?: string | null;
      reason: string;
      ttlHours?: number;
    },
  ) => api.post<PolicyException>(`/companies/${companyId}/policies/exceptions`, data),

  approveException: (companyId: string, exceptionId: string, note?: string | null) =>
    api.post<PolicyException>(
      `/companies/${companyId}/policies/exceptions/${exceptionId}/approve`,
      { note },
    ),

  rejectException: (companyId: string, exceptionId: string, note?: string | null) =>
    api.post<PolicyException>(
      `/companies/${companyId}/policies/exceptions/${exceptionId}/reject`,
      { note },
    ),
};
