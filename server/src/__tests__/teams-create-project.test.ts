import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockTeamService = vi.hoisted(() => ({
  create: vi.fn(),
  getById: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
}));
const mockProjectService = vi.hoisted(() => ({
  create: vi.fn(),
}));
const mockAgentService = vi.hoisted(() => ({
  getById: vi.fn(),
}));
const mockLogActivity = vi.hoisted(() => vi.fn());
const mockRecordGovernedCreation = vi.hoisted(() => vi.fn());

vi.mock("../services/teams.js", () => ({
  teamService: () => mockTeamService,
}));

vi.mock("../services/index.js", () => ({
  agentService: () => mockAgentService,
  logActivity: mockLogActivity,
  projectService: () => mockProjectService,
}));

vi.mock("../services/governed-creation.js", () => ({
  creationActorFromRequest: () => ({
    kind: "human",
    actorType: "user",
    actorId: "user-1",
    userId: "user-1",
    agentId: null,
    agentKeyId: null,
    runId: null,
    model: null,
    source: "ui",
  }),
  creationActivityDetails: (
    actor: { kind: string; actorId: string; source: string },
    extra?: Record<string, unknown>,
  ) => ({
    ...extra,
    createdByKind: actor.kind,
    createdByActorId: actor.actorId,
    createdBySource: actor.source,
  }),
  recordGovernedCreation: mockRecordGovernedCreation,
}));

async function createApp() {
  const [{ teamRoutes }, { errorHandler }] = await Promise.all([
    vi.importActual<typeof import("../routes/teams.js")>("../routes/teams.js"),
    vi.importActual<typeof import("../middleware/index.js")>("../middleware/index.js"),
  ]);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).actor = {
      type: "board",
      userId: "user-1",
      companyIds: ["company-1"],
      memberships: [{ companyId: "company-1", membershipRole: "owner", status: "active" }],
      source: "session",
      isInstanceAdmin: false,
    };
    next();
  });
  app.use("/api", teamRoutes({} as any));
  app.use(errorHandler);
  return app;
}

function buildTeam(overrides: Record<string, unknown> = {}) {
  return {
    id: "team-1",
    companyId: "company-1",
    name: "Ops",
    description: null,
    leadAgentId: null,
    color: "#c2410c",
    metadata: {},
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe("team creation with a first project", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTeamService.create.mockResolvedValue(buildTeam());
    mockTeamService.getById.mockResolvedValue(buildTeam());
    mockProjectService.create.mockResolvedValue({
      id: "project-1",
      companyId: "company-1",
      name: "Ops",
      teamId: "team-1",
      leadAgentId: null,
      goalIds: [],
    });
  });

  it("creates the team and its project in one request", async () => {
    const app = await createApp();
    const res = await request(app)
      .post("/api/companies/company-1/teams")
      .send({ name: "Ops", createProject: true });

    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(mockProjectService.create).toHaveBeenCalledWith(
      "company-1",
      expect.objectContaining({
        name: "Ops",
        teamId: "team-1",
      }),
    );
    expect(mockRecordGovernedCreation).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ entityType: "project", entityId: "project-1" }),
    );
  });

  it("does not create a project when createProject is false", async () => {
    const app = await createApp();
    const res = await request(app)
      .post("/api/companies/company-1/teams")
      .send({ name: "Ops" });

    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(mockProjectService.create).not.toHaveBeenCalled();
  });
});
