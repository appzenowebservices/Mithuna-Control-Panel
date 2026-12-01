import { vi } from "vitest";

/**
 * Complete stub surface for a `vi.mock("../services/index.js", ...)` factory.
 *
 * Route modules import service factories from `../services/index.js`. A mock
 * module that omits one of those exports fails at request time with
 * `No "<name>" export is defined on the "../services/index.js" mock`, which is
 * exactly what happened when `agentMemoryService` landed in
 * `server/src/routes/agents.ts`.
 *
 * Use this helper instead of hand-rolling the mock object so that new upstream
 * exports are covered here (enforced by `services-mock-coverage.test.ts`) and
 * not in every suite:
 *
 * ```ts
 * vi.mock("../services/index.js", () =>
 *   createServicesMock({
 *     agentService: () => mockAgentService,
 *   }),
 * );
 * ```
 *
 * Every default is inert: service factories return an empty object and
 * cross-cutting helpers are no-op spies. Suites override whatever they assert on.
 */

/** A service factory that returns an object with no methods. */
const EMPTY_SERVICE = () => ({});

/** Policy gate is called from dispatch and artifact paths; default to allow. */
const NOOP_POLICY_SERVICE = () => ({
  enforce: async () => ({
    id: null,
    decision: "allow",
    findings: [],
    evaluatedRules: 0,
    policies: 0,
    exceptionsUsed: [],
    note: "No active company policies.",
  }),
  evaluate: async () => ({
    id: null,
    decision: "allow",
    findings: [],
    evaluatedRules: 0,
    policies: 0,
    exceptionsUsed: [],
    note: "No active company policies.",
  }),
});

export function createServicesMock(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    accessService: EMPTY_SERVICE,
    activityService: EMPTY_SERVICE,
    agentInstructionsService: EMPTY_SERVICE,
    agentMemoryService: EMPTY_SERVICE,
    agentService: EMPTY_SERVICE,
    approvalService: EMPTY_SERVICE,
    assetService: EMPTY_SERVICE,
    authorizationService: EMPTY_SERVICE,
    boardAuthService: EMPTY_SERVICE,
    budgetService: EMPTY_SERVICE,
    ceoDirectorService: EMPTY_SERVICE,
    cloudUpstreamService: EMPTY_SERVICE,
    companyArtifactsService: EMPTY_SERVICE,
    companyPortabilityService: EMPTY_SERVICE,
    companySearchService: EMPTY_SERVICE,
    companyService: EMPTY_SERVICE,
    companySkillService: EMPTY_SERVICE,
    companyWorkspaceService: EMPTY_SERVICE,
    costService: EMPTY_SERVICE,
    dashboardService: EMPTY_SERVICE,
    documentAnnotationService: EMPTY_SERVICE,
    documentService: EMPTY_SERVICE,
    environmentRuntimeService: EMPTY_SERVICE,
    environmentService: EMPTY_SERVICE,
    executionWorkspaceService: EMPTY_SERVICE,
    externalObjectService: EMPTY_SERVICE,
    feedbackService: EMPTY_SERVICE,
    financeService: EMPTY_SERVICE,
    getStorageService: EMPTY_SERVICE,
    goalService: EMPTY_SERVICE,
    harnessService: EMPTY_SERVICE,
    heartbeatService: EMPTY_SERVICE,
    hermesSessionService: EMPTY_SERVICE,
    hindsightService: EMPTY_SERVICE,
    inboxDismissalService: EMPTY_SERVICE,
    instanceSettingsService: EMPTY_SERVICE,
    issueApprovalService: EMPTY_SERVICE,
    issueRecoveryActionService: EMPTY_SERVICE,
    issueReferenceService: EMPTY_SERVICE,
    issueService: EMPTY_SERVICE,
    issueStructuredCardService: EMPTY_SERVICE,
    issueThreadInteractionService: EMPTY_SERVICE,
    issueTreeControlService: EMPTY_SERVICE,
    policyService: NOOP_POLICY_SERVICE,
    productivityReviewService: EMPTY_SERVICE,
    projectService: EMPTY_SERVICE,
    resourceMembershipService: EMPTY_SERVICE,
    routineService: EMPTY_SERVICE,
    secretService: EMPTY_SERVICE,
    sidebarBadgeService: EMPTY_SERVICE,
    sidebarPreferenceService: EMPTY_SERVICE,
    taskWatchdogService: EMPTY_SERVICE,
    teamsCatalogService: EMPTY_SERVICE,
    teamService: EMPTY_SERVICE,
    teamSkillService: EMPTY_SERVICE,
    workProductService: EMPTY_SERVICE,
    workspaceFileResourceService: EMPTY_SERVICE,
    workspaceOperationService: EMPTY_SERVICE,
    logActivity: vi.fn(),
    publishLiveEvent: vi.fn(),
    ...overrides,
  };
}
