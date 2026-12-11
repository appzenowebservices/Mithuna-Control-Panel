#!/usr/bin/env node
/**
 * Link every ADDies team to a project and rehome existing issues.
 *
 * Dry run (default):
 *   node scripts/repair-team-projects.mjs
 * Apply:
 *   node scripts/repair-team-projects.mjs --apply
 *
 * The script is idempotent: it reuses a project already linked to a team and
 * only moves issues whose project differs from the target.
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { Client } = require("../node_modules/.pnpm/pg@8.18.0/node_modules/pg");

const API_BASE = process.env.PAPERCLIP_API_URL ?? "http://localhost:3100/api";
const EMAIL = process.env.PAPERCLIP_EMAIL ?? "superadmin@mithuna.local";
const PASSWORD = process.env.PAPERCLIP_PASSWORD ?? "MithunaLocal2026";
const DATABASE_URL =
  process.env.DATABASE_URL ?? "postgres://paperclip:paperclip@127.0.0.1:54329/paperclip";
const COMPANY_ID = process.env.PAPERCLIP_COMPANY_ID ?? "5ac1820e-fddc-431f-9429-31f8da104259";
const APPLY = process.argv.includes("--apply");

const GOALS = {
  mission: "4ff8f43b-77e1-45d2-88ee-487af2ff0e20",
  productionSafety: "00bab081-3ce6-4224-9fcc-08cf2f78a82f",
  knowNumbers: "bbc917bf-beca-45f2-a720-1fbcbb2bd3c2",
  convertDensify: "9b4a7f22-672c-480b-ada5-12d7257c0347",
  firstPaidOrder: "951b5a39-b195-489f-9b90-5c3c14b5a8c6",
  repeatableDemand: "599e4327-848a-4539-96de-0eb6f0b5b38e",
};

const TEAM_PROJECTS = {
  "Engineering & Automation": {
    reuseName: "Addies",
    goals: [GOALS.productionSafety, GOALS.knowNumbers],
    description:
      "Owns platform reliability, production safety, and launch engineering for Addies.",
  },
  Executive: {
    goals: [GOALS.mission, GOALS.firstPaidOrder],
    description: "Company direction, launch decisions, and cross-team coordination.",
  },
  "Growth & Marketing": {
    goals: [GOALS.firstPaidOrder, GOALS.repeatableDemand, GOALS.convertDensify],
    description: "Demand generation, launch send, and first paid orders.",
  },
  "Catalog & Merchandising": {
    goals: [GOALS.convertDensify, GOALS.firstPaidOrder],
    description: "Product catalog, pricing, and stock readiness for Radhika Kirana Store.",
  },
  "Store Operations": {
    goals: [GOALS.firstPaidOrder],
    description: "Store hours, staffing, packing, and acceptance SLA for 225001.",
  },
  "Customer Experience": {
    goals: [GOALS.firstPaidOrder],
    description: "Customer support SOPs, cancellations, refunds, and response quality.",
  },
  "Fulfillment & Logistics": {
    goals: [GOALS.firstPaidOrder],
    description: "Delivery SLA and rider capacity for 225001.",
  },
  "Finance & Analytics": {
    goals: [GOALS.mission, GOALS.firstPaidOrder],
    description: "Unit economics, contribution margin, and budget discipline.",
  },
};

const UNASSIGNED_ISSUE_TEAM = "Executive";

let cookie = "";
let currentUserId = "board";

async function api(path, init = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      origin: API_BASE.replace(/\/api$/, ""),
      cookie,
      ...(init.headers ?? {}),
    },
  });
  const setCookies = response.headers.getSetCookie?.() ?? [];
  if (setCookies.length > 0) cookie = setCookies.map((value) => value.split(";")[0]).join("; ");
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  if (!response.ok) {
    throw new Error(`${init.method ?? "GET"} ${path} -> ${response.status}: ${text}`);
  }
  return body;
}

async function signIn() {
  const result = await api("/auth/sign-in/email", {
    method: "POST",
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  currentUserId = result?.user?.id ?? result?.userId ?? "board";
}

function buildPlan({ teams, projects, agents, issues }) {
  const teamByName = new Map(teams.map((team) => [team.name, team]));
  const agentById = new Map(agents.map((agent) => [agent.id, agent]));
  const projectByTeam = new Map(
    projects.filter((project) => project.teamId).map((project) => [project.teamId, project]),
  );

  const targets = [];
  for (const [teamName, config] of Object.entries(TEAM_PROJECTS)) {
    const team = teamByName.get(teamName);
    if (!team) throw new Error(`Team not found: ${teamName}`);
    const existing =
      (config.reuseName ? projects.find((project) => project.name === config.reuseName) : null) ??
      projectByTeam.get(team.id) ??
      null;
    targets.push({
      team,
      existing,
      name: teamName,
      description: config.description,
      goals: config.goals,
      color: team.color ?? "#c2410c",
    });
  }

  const targetByTeam = new Map(targets.map((target) => [target.team.id, target]));
  const issueMoves = [];
  const skipped = [];
  for (const issue of issues) {
    const agent = issue.assigneeAgentId ? agentById.get(issue.assigneeAgentId) : null;
    const teamName =
      (agent?.teamId ? teams.find((team) => team.id === agent.teamId)?.name : null) ??
      UNASSIGNED_ISSUE_TEAM;
    const target = targetByTeam.get(teamByName.get(teamName)?.id);
    if (!target) {
      skipped.push({ identifier: issue.identifier, reason: `No target for team ${teamName}` });
      continue;
    }
    const targetProject = target.existing;
    if (!targetProject) {
      issueMoves.push({
        identifier: issue.identifier,
        issueId: issue.id,
        fromProjectId: issue.projectId ?? null,
        targetTeam: teamName,
        targetProjectName: target.name,
        targetProjectId: null,
        deferred: true,
      });
      continue;
    }
    if ((issue.projectId ?? null) === targetProject.id) continue;
    issueMoves.push({
      identifier: issue.identifier,
      issueId: issue.id,
      fromProjectId: issue.projectId ?? null,
      targetTeam: teamName,
      targetProjectName: targetProject.name,
      targetProjectId: targetProject.id,
      deferred: false,
    });
  }

  const teamLeadFixes = [];
  for (const team of teams) {
    if (!team.leadAgentId) continue;
    if (!agentById.has(team.leadAgentId)) {
      const activeMember = agents.find((agent) => agent.teamId === team.id);
      if (activeMember) {
        teamLeadFixes.push({
          teamId: team.id,
          teamName: team.name,
          fromLeadAgentId: team.leadAgentId,
          toLeadAgentId: activeMember.id,
          toLeadAgentName: activeMember.name,
        });
      }
    }
  }

  return { targets, issueMoves, skipped, teamLeadFixes };
}

async function applyPlan(plan) {
  const leadByTeam = new Map(
    plan.teamLeadFixes.map((fix) => [fix.teamId, fix.toLeadAgentId]),
  );
  for (const fix of plan.teamLeadFixes) {
    await api(`/companies/${COMPANY_ID}/teams/${fix.teamId}`, {
      method: "PATCH",
      body: JSON.stringify({ leadAgentId: fix.toLeadAgentId }),
    });
    console.log(`fixed team lead ${fix.teamName}: ${fix.fromLeadAgentId} -> ${fix.toLeadAgentName}`);
  }

  const projectIdByTeamName = new Map();
  for (const target of plan.targets) {
    const payload = {
      name: target.name,
      description: target.description,
      status: "backlog",
      teamId: target.team.id,
      leadAgentId: leadByTeam.get(target.team.id) ?? target.team.leadAgentId,
      color: target.color,
      goalIds: target.goals,
    };
    if (target.existing) {
      await api(`/projects/${target.existing.id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      projectIdByTeamName.set(target.name, target.existing.id);
      console.log(`updated project ${target.name} (${target.existing.id})`);
      continue;
    }
    const created = await api(`/companies/${COMPANY_ID}/projects`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    projectIdByTeamName.set(target.name, created.id);
    console.log(`created project ${target.name} (${created.id})`);
  }

  const moves = plan.issueMoves
    .map((move) => ({ ...move, targetProjectId: projectIdByTeamName.get(move.targetTeam) }))
    .filter((move) => move.targetProjectId && move.targetProjectId !== move.fromProjectId);
  if (moves.length === 0) {
    console.log("no issue moves needed");
    return;
  }

  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    await client.query("begin");
    for (const move of moves) {
      await client.query(
        "update issues set project_id = $1, updated_at = now() where id = $2 and project_id is distinct from $1",
        [move.targetProjectId, move.issueId],
      );
    }
    await client.query(
      `insert into activity_log (company_id, actor_type, actor_id, action, entity_type, entity_id, details)
       values ($1::uuid, 'user', $2::text, 'team_projects.backfilled', 'company', $1::text, $3::jsonb)`,
      [
        COMPANY_ID,
        currentUserId,
        JSON.stringify({
          source: "scripts/repair-team-projects.mjs",
          movedIssueCount: moves.length,
          moves: moves.map((move) => ({
            identifier: move.identifier,
            fromProjectId: move.fromProjectId,
            toProjectId: move.targetProjectId,
            team: move.targetTeam,
          })),
        }),
      ],
    );
    await client.query("commit");
    console.log(`moved ${moves.length} issues`);
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    await client.end();
  }
}

async function main() {
  await signIn();
  const [teams, projects, agents, issues] = await Promise.all([
    api(`/companies/${COMPANY_ID}/teams`),
    api(`/companies/${COMPANY_ID}/projects`),
    api(`/companies/${COMPANY_ID}/agents`),
    api(`/companies/${COMPANY_ID}/issues?limit=500`),
  ]);
  const plan = buildPlan({ teams, projects, agents, issues });

  console.log(
    JSON.stringify(
      {
        mode: APPLY ? "apply" : "dry-run",
        companyId: COMPANY_ID,
        teams: teams.length,
        projects: projects.length,
        issues: issues.length,
        teamLeadFixes: plan.teamLeadFixes,
        projectsToCreateOrUpdate: plan.targets.map((target) => ({
          team: target.team.name,
          project: target.name,
          existingProjectId: target.existing?.id ?? null,
          goals: target.goals,
        })),
        issueMoves: plan.issueMoves.map((move) => ({
          issue: move.identifier,
          fromProjectId: move.fromProjectId,
          targetTeam: move.targetTeam,
          targetProject: move.targetProjectName,
        })),
        skipped: plan.skipped,
      },
      null,
      2,
    ),
  );

  if (!APPLY) {
    console.log("dry-run only; pass --apply to write");
    return;
  }

  await applyPlan(plan);

  const [verifyProjects, verifyIssues] = await Promise.all([
    api(`/companies/${COMPANY_ID}/projects`),
    api(`/companies/${COMPANY_ID}/issues?limit=500`),
  ]);
  const projectsByTeam = new Map(
    verifyProjects.filter((project) => project.teamId).map((project) => [project.teamId, project]),
  );
  const missing = teams.filter((team) => !projectsByTeam.has(team.id));
  const unmapped = verifyIssues.filter((issue) => !issue.projectId);
  console.log(
    JSON.stringify(
      {
        applied: true,
        projects: verifyProjects.length,
        teamsWithoutProject: missing.map((team) => team.name),
        issuesWithoutProject: unmapped.map((issue) => issue.identifier),
      },
      null,
      2,
    ),
  );
  if (missing.length > 0 || unmapped.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error("ERR", error.message);
  process.exit(1);
});
