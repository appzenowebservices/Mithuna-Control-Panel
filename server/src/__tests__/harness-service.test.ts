import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  agents,
  companies,
  createDb,
  harnessEdits,
  harnessEvalRuns,
  harnessEvalSuites,
  harnessVersions,
} from "@paperclipai/db";
import {
  getEmbeddedPostgresTestSupport,
  startEmbeddedPostgresTestDatabase,
} from "./helpers/embedded-postgres.js";
import {
  harnessService,
  redactHarnessConfig,
  scoreHarnessEval,
} from "../services/harness.js";

const embeddedPostgresSupport = await getEmbeddedPostgresTestSupport();
const describeEmbeddedPostgres = embeddedPostgresSupport.supported ? describe : describe.skip;

if (!embeddedPostgresSupport.supported) {
  console.warn(
    `Skipping embedded Postgres harness tests on this host: ${
      embeddedPostgresSupport.reason ?? "unsupported environment"
    }`,
  );
}

describe("redactHarnessConfig", () => {
  it("redacts credential-like fields at any depth", () => {
    const redacted = redactHarnessConfig({
      apiKey: "sk-live",
      nested: { authToken: "value", safe: "keep" },
    }) as Record<string, any>;
    expect(redacted.apiKey).toBe("[redacted]");
    expect(redacted.nested.authToken).toBe("[redacted]");
    expect(redacted.nested.safe).toBe("keep");
  });
});

describe("scoreHarnessEval", () => {
  it("computes weighted pass rates and scores", () => {
    const tasks = [
      { id: "a", prompt: "a", weight: 2 },
      { id: "b", prompt: "b", weight: 1 },
    ];
    expect(
      scoreHarnessEval("pass_rate", tasks, [
        { taskId: "a", passed: true },
        { taskId: "b", passed: false },
      ]),
    ).toBeCloseTo(2 / 3, 4);
    expect(
      scoreHarnessEval("score", tasks, [
        { taskId: "a", score: 0.5 },
        { taskId: "b", score: 1 },
      ]),
    ).toBeCloseTo(2 / 3, 4);
  });
});

describeEmbeddedPostgres("harnessService SIM loop", () => {
  let db!: ReturnType<typeof createDb>;
  let tempDb: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>> | null = null;
  let companyId = "";
  let agentId = "";

  beforeAll(async () => {
    tempDb = await startEmbeddedPostgresTestDatabase("paperclip-harness-service-");
    db = createDb(tempDb.connectionString);
  }, 20_000);

  afterEach(async () => {
    await db.delete(harnessEvalRuns);
    await db.delete(harnessEdits);
    await db.delete(harnessEvalSuites);
    await db.delete(harnessVersions);
    await db.delete(agents);
    await db.delete(companies);
  });

  afterAll(async () => {
    await tempDb?.cleanup();
  });

  async function seedCompanyAndAgent() {
    companyId = randomUUID();
    agentId = randomUUID();
    await db.insert(companies).values({
      id: companyId,
      name: "SIM Test Co",
      issuePrefix: `S${companyId.replace(/-/g, "").slice(0, 6).toUpperCase()}`,
    });
    await db.insert(agents).values({
      id: agentId,
      companyId,
      name: "Harness Optimizer",
      role: "engineer",
      status: "idle",
      adapterType: "codex_local",
      adapterConfig: { model: "gpt-5.2", mcpServers: { secretToken: "do-not-store" } },
      runtimeConfig: {},
      permissions: {},
    });
  }

  it("requires a gain over baseline before promotion and supersedes the baseline", async () => {
    await seedCompanyAndAgent();
    const harness = harnessService(db);

    const baseline = await harness.snapshotVersion({
      companyId,
      agentId,
      createdByUserId: "user-1",
      createdByAgentId: null,
    });
    expect(baseline.status).toBe("active");
    expect(JSON.stringify(baseline.config)).not.toContain("do-not-store");

    const candidate = await harness.createCandidate({
      companyId,
      parentVersionId: baseline.id,
      config: { ...baseline.config, instructions: { promptTemplate: "try again" } },
      createdByUserId: null,
      createdByAgentId: agentId,
    });
    expect(candidate.status).toBe("draft");

    const edit = await harness.proposeEdit({
      companyId,
      candidateVersionId: candidate.id,
      baselineVersionId: baseline.id,
      title: "Add retry guidance",
      rootCause: "The agent stops after one failed test run.",
      rationale: "A retry loop recovers transient failures.",
      predictedOutcome: "Pass rate rises from 50% to 100%.",
      evidence: { runIds: ["run-1"] },
      createdByUserId: "user-1",
      createdByAgentId: null,
    });
    expect(edit.status).toBe("proposed");

    const suite = await harness.createSuite({
      companyId,
      name: "Acceptance",
      metric: "pass_rate",
      heldOut: true,
      tasks: [
        { id: "t1", prompt: "First task" },
        { id: "t2", prompt: "Second task" },
      ],
      baselineScore: 0.5,
      createdByUserId: "user-1",
      createdByAgentId: null,
    });

    await harness.recordEvaluation({
      companyId,
      editId: edit.id,
      suiteId: suite.id,
      results: [
        { taskId: "t1", passed: true },
        { taskId: "t2", passed: false },
      ],
      createdByUserId: "user-1",
      createdByAgentId: null,
    });

    await expect(
      harness.promoteEdit({
        companyId,
        editId: edit.id,
        decidedByUserId: "user-1",
        decidedByAgentId: null,
      }),
    ).rejects.toThrow(/must exceed baseline/);

    const passingRun = await harness.recordEvaluation({
      companyId,
      editId: edit.id,
      suiteId: suite.id,
      results: [
        { taskId: "t1", passed: true },
        { taskId: "t2", passed: true },
      ],
      createdByUserId: "user-1",
      createdByAgentId: null,
    });
    expect(passingRun.score).toBe(1);

    const promoted = await harness.promoteEdit({
      companyId,
      editId: edit.id,
      note: "Owner approved after held-out gain.",
      decidedByUserId: "user-1",
      decidedByAgentId: null,
    });
    expect(promoted?.status).toBe("promoted");

    const versions = await harness.listVersions(companyId);
    const active = versions.filter((version) => version.status === "active");
    expect(active).toHaveLength(1);
    expect(active[0]?.id).toBe(candidate.id);
    expect(versions.find((version) => version.id === baseline.id)?.status).toBe("superseded");

    const overview = await harness.getOverview(companyId);
    expect(overview.stats.promotedEdits).toBe(1);
    expect(overview.stats.totalRuns).toBe(2);
  });
});
