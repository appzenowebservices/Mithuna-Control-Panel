import { describe, expect, it } from "vitest";
import { scopedBoardReadAllowed } from "../services/authorization.js";

const scope = {
  scoped: true,
  userId: "user-1",
  projectIds: new Set(["project-1"]),
  agentIds: new Set(["agent-1"]),
};

describe("scopedBoardReadAllowed", () => {
  it("allows assigned projects and denies unassigned ones", () => {
    expect(
      scopedBoardReadAllowed(
        {
          action: "project:read",
          resource: { type: "project", companyId: "company-1", projectId: "project-1" },
        },
        scope,
      ),
    ).toBe(true);
    expect(
      scopedBoardReadAllowed(
        {
          action: "project:read",
          resource: { type: "project", companyId: "company-1", projectId: "project-2" },
        },
        scope,
      ),
    ).toBe(false);
  });

  it("allows assigned agents and denies unassigned ones", () => {
    expect(
      scopedBoardReadAllowed(
        {
          action: "agent:read",
          resource: { type: "agent", companyId: "company-1", agentId: "agent-1" },
        },
        scope,
      ),
    ).toBe(true);
    expect(
      scopedBoardReadAllowed(
        {
          action: "agent:read",
          resource: { type: "agent", companyId: "company-1", agentId: "agent-2" },
        },
        scope,
      ),
    ).toBe(false);
  });

  it("allows issues via project, assigned agent, or assigned user", () => {
    const base = {
      type: "issue" as const,
      companyId: "company-1",
      issueId: "issue-1",
    };
    expect(
      scopedBoardReadAllowed(
        { action: "issue:read", resource: { ...base, projectId: "project-1" } },
        scope,
      ),
    ).toBe(true);
    expect(
      scopedBoardReadAllowed(
        { action: "issue:read", resource: { ...base, assigneeAgentId: "agent-1" } },
        scope,
      ),
    ).toBe(true);
    expect(
      scopedBoardReadAllowed(
        { action: "issue:read", resource: { ...base, assigneeUserId: "user-1" } },
        scope,
      ),
    ).toBe(true);
    expect(
      scopedBoardReadAllowed(
        {
          action: "issue:read",
          resource: { ...base, projectId: "project-2", assigneeUserId: "user-2" },
        },
        scope,
      ),
    ).toBe(false);
  });

  it("keeps company-wide reads owner/admin only", () => {
    expect(
      scopedBoardReadAllowed(
        { action: "company_scope:read", resource: { type: "company", companyId: "company-1" } },
        scope,
      ),
    ).toBe(false);
    expect(
      scopedBoardReadAllowed(
        { action: "company_scope:read", resource: { type: "company", companyId: "company-1" } },
        { ...scope, scoped: false },
      ),
    ).toBe(true);
  });
});
