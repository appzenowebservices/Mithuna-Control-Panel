import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const companyId = "11111111-1111-4111-8111-111111111111";
const editId = "22222222-2222-4222-8222-222222222222";

const mockHarnessService = vi.hoisted(() => ({
  getOverview: vi.fn(),
  listVersions: vi.fn(),
  getVersion: vi.fn(),
  snapshotVersion: vi.fn(),
  createCandidate: vi.fn(),
  listEdits: vi.fn(),
  getEdit: vi.fn(),
  proposeEdit: vi.fn(),
  listSuites: vi.fn(),
  getSuite: vi.fn(),
  createSuite: vi.fn(),
  listRuns: vi.fn(),
  recordEvaluation: vi.fn(),
  latestRunForEdit: vi.fn(),
  baselineScoreForEdit: vi.fn(),
  promoteEdit: vi.fn(),
  revertEdit: vi.fn(),
  rejectEdit: vi.fn(),
}));

const mockAccessService = vi.hoisted(() => ({
  canUser: vi.fn(),
}));

const mockPolicyService = vi.hoisted(() => ({
  enforce: vi.fn(),
}));

async function createApp(actor: Record<string, unknown>) {
  vi.doMock("../services/index.js", () => ({
    accessService: () => mockAccessService,
    harnessService: () => mockHarnessService,
    policyService: () => mockPolicyService,
    logActivity: vi.fn(),
  }));
  const [{ harnessRoutes }, { errorHandler }] = await Promise.all([
    vi.importActual<typeof import("../routes/harness.js")>("../routes/harness.js"),
    vi.importActual<typeof import("../middleware/index.js")>("../middleware/index.js"),
  ]);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).actor = actor;
    next();
  });
  app.use("/api", harnessRoutes({} as any));
  app.use(errorHandler);
  return app;
}

function boardActor(overrides: Record<string, unknown> = {}) {
  return {
    type: "board",
    source: "session",
    userId: "user-1",
    isInstanceAdmin: false,
    companyIds: [companyId],
    memberships: [{ companyId, status: "active", membershipRole: "operator" }],
    ...overrides,
  };
}

describe("harness routes", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mockAccessService.canUser.mockResolvedValue(false);
    mockPolicyService.enforce.mockResolvedValue({
      decision: "allow",
      findings: [],
      evaluatedRules: 1,
    });
    mockHarnessService.getEdit.mockResolvedValue({
      id: editId,
      companyId,
      harnessKey: `agent:${companyId}`,
      candidateVersionId: "33333333-3333-4333-8333-333333333333",
      baselineVersionId: "44444444-4444-4444-8444-444444444444",
      status: "evaluating",
    });
    mockHarnessService.latestRunForEdit.mockResolvedValue(null);
    mockHarnessService.baselineScoreForEdit.mockResolvedValue({ score: null, source: "missing" });
    mockHarnessService.promoteEdit.mockResolvedValue({ id: editId, status: "promoted" });
  });

  it("blocks an operator without owner/admin permission from promoting", async () => {
    const app = await createApp(boardActor());
    const response = await request(app)
      .post(`/api/companies/${companyId}/harness/edits/${editId}/promote`)
      .send({ note: "try it" });
    expect(response.status).toBe(403);
    expect(response.body.error).toMatch(/owner or admin/i);
    expect(mockHarnessService.promoteEdit).not.toHaveBeenCalled();
  });

  it("allows an owner with manage-permissions to promote", async () => {
    mockAccessService.canUser.mockResolvedValue(true);
    const app = await createApp(boardActor());
    const response = await request(app)
      .post(`/api/companies/${companyId}/harness/edits/${editId}/promote`)
      .send({ note: "held-out gain" });
    expect(response.status).toBe(200);
    expect(mockHarnessService.promoteEdit).toHaveBeenCalledWith(
      expect.objectContaining({ companyId, editId, note: "held-out gain" }),
    );
  });

  it("never lets an agent promote its own harness edit", async () => {
    const app = await createApp({
      type: "agent",
      source: "agent_key",
      companyId,
      agentId: "33333333-3333-4333-8333-333333333333",
    });
    const response = await request(app)
      .post(`/api/companies/${companyId}/harness/edits/${editId}/promote`)
      .send({});
    expect(response.status).toBe(403);
    expect(response.body.error).toMatch(/human company owner or admin/i);
  });

  it("never lets an agent rewrite the held-out eval suite", async () => {
    const app = await createApp({
      type: "agent",
      source: "agent_key",
      companyId,
      agentId: "33333333-3333-4333-8333-333333333333",
    });
    const response = await request(app)
      .post(`/api/companies/${companyId}/harness/suites`)
      .send({
        name: "Agent-authored suite",
        metric: "pass_rate",
        tasks: [{ id: "t1", prompt: "Pass me" }],
      });
    expect(response.status).toBe(403);
    expect(response.body.error).toMatch(/manage evaluation suites/i);
    expect(mockHarnessService.createSuite).not.toHaveBeenCalled();
  });
});
