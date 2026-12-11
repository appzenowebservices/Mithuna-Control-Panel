import type { Db } from "@paperclipai/db";
import { authUsers, companies } from "@paperclipai/db";
import { eq } from "drizzle-orm";

type WelcomeEmailInput = {
  email: string;
  name?: string | null;
  companyName?: string | null;
  role?: string | null;
};

type TeamAssignmentEmailInput = {
  email: string;
  name?: string | null;
  companyName?: string | null;
  teamName: string;
  projectNames: string[];
  agentNames: string[];
  membershipRole?: string | null;
};

type PatraConfig = {
  url: string;
  user: string;
  password: string;
  templateId: number;
  landingUrl: string;
};

type PatraLogger = {
  warn: (obj: unknown, msg: string) => void;
  info: (obj: unknown, msg: string) => void;
};

function readPatraConfig(): PatraConfig | null {
  const user = process.env.PATRA_API_USER?.trim();
  const password = process.env.PATRA_API_PASSWORD;
  const templateId = Number(process.env.PATRA_WELCOME_TEMPLATE_ID);
  if (!user || !password || !Number.isFinite(templateId) || templateId <= 0) return null;
  const url = (process.env.PATRA_API_URL?.trim() || "https://omnipost.appzenowebservices.com").replace(/\/+$/, "");
  const landingUrl = (process.env.PAPERCLIP_PUBLIC_URL?.trim() || url).replace(/\/+$/, "");
  return { url, user, password, templateId, landingUrl };
}

export function isWelcomeEmailConfigured(): boolean {
  return readPatraConfig() !== null;
}

async function sendPatraEmail(
  email: string,
  data: Record<string, string>,
  logger: PatraLogger,
): Promise<boolean> {
  const config = readPatraConfig();
  if (!config) return false;
  if (!email.trim()) return false;

  const auth = Buffer.from(`${config.user}:${config.password}`).toString("base64");
  try {
    const response = await fetch(`${config.url}/api/tx`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        subscriber_mode: "external",
        subscriber_emails: [email.trim()],
        template_id: config.templateId,
        content_type: "html",
        data: {
          ...data,
          email: email.trim(),
          login_url: `${config.landingUrl}/`,
        },
      }),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      logger.warn(
        { status: response.status, body: body.slice(0, 300) },
        "Patra email failed",
      );
      return false;
    }
    logger.info({ email: email.trim() }, "Patra email sent");
    return true;
  } catch (err) {
    logger.warn({ err }, "Patra email request failed");
    return false;
  }
}

/**
 * Sends the "you now have access" email through Patra's transactional API.
 * Best-effort: returns false and logs instead of throwing, so granting access
 * never fails because the mail service is down.
 */
export async function sendWelcomeEmail(
  input: WelcomeEmailInput,
  logger: PatraLogger,
): Promise<boolean> {
  return sendPatraEmail(
    input.email,
    {
      name: input.name?.trim() || input.email.split("@")[0],
      company_name: input.companyName?.trim() || "your workspace",
      role: input.role ?? "member",
      assignment: "Full workspace access",
    },
    logger,
  );
}

/**
 * Sends the team + project assignment email through the same Patra welcome
 * template. Used when a human is added to a team, so the invite names the
 * workspace, team, projects, and agents they were assigned.
 */
export async function sendTeamAssignmentEmail(
  input: TeamAssignmentEmailInput,
  logger: PatraLogger,
): Promise<boolean> {
  const projectLabel =
    input.projectNames.length > 0 ? input.projectNames.join(", ") : "No project assigned yet";
  const agentLabel =
    input.agentNames.length > 0 ? input.agentNames.join(", ") : "No agent assigned yet";
  const roleParts = [input.membershipRole?.trim() || "Team member", input.teamName];
  const extraProjects = input.projectNames.filter((name) => name !== input.teamName);
  if (extraProjects.length > 0) roleParts.push(extraProjects.join(", "));

  return sendPatraEmail(
    input.email,
    {
      name: input.name?.trim() || input.email.split("@")[0],
      company_name: input.companyName?.trim() || "your workspace",
      role: roleParts.join(" — "),
      team_name: input.teamName,
      project_names: projectLabel,
      agent_names: agentLabel,
      assignment: `Team: ${input.teamName} · Projects: ${projectLabel} · Agents: ${agentLabel}`,
    },
    logger,
  );
}

/**
 * Loads the recipient + company and sends the welcome email. Fire-and-forget
 * callers should still handle the returned promise.
 */
export async function sendCompanyAccessWelcomeEmail(
  db: Db,
  input: { userId: string; companyId: string },
  logger: PatraLogger,
): Promise<boolean> {
  if (!isWelcomeEmailConfigured()) return false;
  const [user, company] = await Promise.all([
    db
      .select({ email: authUsers.email, name: authUsers.name })
      .from(authUsers)
      .where(eq(authUsers.id, input.userId))
      .then((rows) => rows[0] ?? null),
    db
      .select({ name: companies.name })
      .from(companies)
      .where(eq(companies.id, input.companyId))
      .then((rows) => rows[0] ?? null),
  ]);
  if (!user?.email) return false;
  return sendWelcomeEmail(
    {
      email: user.email,
      name: user.name,
      companyName: company?.name ?? null,
    },
    logger,
  );
}
