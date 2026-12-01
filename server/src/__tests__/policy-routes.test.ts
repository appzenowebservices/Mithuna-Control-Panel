import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const companyId = "11111111-1111-4111-8111-111111111111";

const mockPolicyService = vi.hoisted(() => ({
  getOverview: vi.fn(),
  listPolicies: vi.fn(),
  getPolicy: vi.fn(),
  createPolicy: vi.fn(),
  updatePolicy: vi.fn(),
  setPolicyStatus: vi.fn(),
  listEvaluations: vi.fn(),
  listExceptions: vi.fn(),
  evaluate: vi.fn(),
  enforce: vi.fn(),
  createException: vi.fn(),
  decideException: vi.fn(),
}));

const mockAccessService = vi.hoisted(() => ({
  canUser: vi.fn(),
}));

async function createApp(actor: Record<string, unknown>) {
  vi.doMock("../services/index.js", () => ({
    accessService: () => mockAccessService,
    policyService: () => mockPolicyService,
    logActivity: vi.fn(),
  }));
  const [{ policyRoutes }, { errorHandler }] = await Promise.all([
    vi.importActual<typeof import("../routes/policies.js")>("../routes/policies.js"),
    vi.importActual<typeof import("../middleware/index.js")>("../middleware/index.js"),
  ]);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).actor = actor;
    next();
  });
  app.use("/api", policyRoutes({} as any));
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

describe("policy routes", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mockAccessService.canUser.mockResolvedValue(false);
    mockPolicyService.createPolicy.mockResolvedValue({
      id: "policy-1",
      companyId,
      key: "grounding",
      title: "Grounding",
      version: 1,
    });
    mockPolicyService.decideException.mockResolvedValue({
      id: "exc-1",
      companyId,
      policyId: "policy-1",
      status: "approved",
    });
    mockPolicyService.evaluate.mockResolvedValue({
      id: null,
      decision: "allow",
      findings: [],
      evaluatedRules: 0,
      policies: 0,
      exceptionsUsed: [],
      note: "No active company policies.",
    });
  });

  it("blocks an agent from creating a policy", async () => {
    const app = await createApp({
      type: "agent",
      source: "agent_key",
      companyId,
      agentId: "22222222-2222-4222-8222-222222222222",
    });
    const response = await request(app)
      .post(`/api/companies/${companyId}/policies`)
      .send({ key: "grounding", title: "Grounding" });
    expect(response.status).toBe(403);
    expect(response.body.error).toMatch(/human company owner or admin/i);
    expect(mockPolicyService.createPolicy).not.toHaveBeenCalled();
  });

  it("blocks an operator without manage-permissions from creating a policy", async () => {
    const app = await createApp(boardActor());
    const response = await request(app)
      .post(`/api/companies/${companyId}/policies`)
      .send({ key: "grounding", title: "Grounding" });
    expect(response.status).toBe(403);
    expect(response.body.error).toMatch(/owner or admin/i);
  });

  it("allows an owner to create a policy", async () => {
    mockAccessService.canUser.mockResolvedValue(true);
    const app = await createApp(boardActor());
    const response = await request(app)
      .post(`/api/companies/${companyId}/policies`)
      .send({ key: "grounding", title: "Grounding" });
    expect(response.status).toBe(201);
    expect(mockPolicyService.createPolicy).toHaveBeenCalledWith(
      expect.objectContaining({ companyId, key: "grounding", title: "Grounding" }),
    );
  });

  it("allows an agent to evaluate but not to approve an exception", async () => {
    const agentActor = {
      type: "agent",
      source: "agent_key",
      companyId,
      agentId: "22222222-2222-4222-8222-222222222222",
    };
    const app = await createApp(agentActor);
    const evaluation = await request(app)
      .post(`/api/companies/${companyId}/policies/evaluate`)
      .send({ action: "agent.dispatch", resourceType: "agent", persist: false });
    expect(evaluation.status).toBe(200);
    expect(mockPolicyService.evaluate).toHaveBeenCalled();

    const approval = await request(app)
      .post(`/api/companies/${companyId}/policies/exceptions/exc-1/approve`)
      .send({ note: "self approve" });
    expect(approval.status).toBe(403);
    expect(mockPolicyService.decideException).not.toHaveBeenCalled();
  });
});
