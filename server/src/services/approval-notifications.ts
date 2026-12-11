import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { eq } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import { agents } from "@paperclipai/db";
import type { IssueCommentMetadata } from "@paperclipai/shared";
import { logger } from "../middleware/logger.js";
import { issueService } from "./issues.js";

const execFileAsync = promisify(execFile);

/** Interaction kinds that put a human decision on the critical path. */
export const HUMAN_APPROVAL_INTERACTION_KINDS = new Set([
  "request_confirmation",
  "request_checkbox_confirmation",
  "ask_user_questions",
]);

export function isHumanApprovalInteractionKind(kind: string): boolean {
  return HUMAN_APPROVAL_INTERACTION_KINDS.has(kind);
}

export interface ApprovalNotificationIssue {
  id: string;
  identifier: string;
  title: string;
}

export interface ApprovalNotificationInteraction {
  id: string;
  kind: string;
  title?: string | null;
  summary?: string | null;
  createdByAgentId?: string | null;
}

export interface ApprovalNotificationInput {
  db: Db;
  companyId: string;
  issue: ApprovalNotificationIssue;
  interaction: ApprovalNotificationInteraction;
  agentId?: string | null;
}

const BOARD_OPERATIONS_TITLE = "Board Operations";
const MAX_DEDUPE_ENTRIES = 1000;
const notifiedInteractionIds = new Set<string>();

function publicBaseUrl(): string {
  const raw =
    process.env.PAPERCLIP_PUBLIC_URL?.trim() ||
    process.env.BETTER_AUTH_URL?.trim() ||
    process.env.BETTER_AUTH_BASE_URL?.trim();
  return (raw || "http://localhost:3100").replace(/\/+$/, "");
}

export function buildIssueUrl(issue: { identifier: string }): string {
  const prefix = issue.identifier.split("-")[0]?.toUpperCase() || "ADD";
  return `${publicBaseUrl()}/${prefix}/issues/${encodeURIComponent(issue.identifier)}`;
}

export function formatApprovalMessage(input: {
  issue: ApprovalNotificationIssue;
  interaction: ApprovalNotificationInteraction;
  agentName?: string | null;
}): string {
  const lines = [
    `🔔 Approval needed — ${input.issue.identifier}`,
    input.issue.title,
  ];
  if (input.agentName) lines.push(`Agent: ${input.agentName}`);
  const detail = input.interaction.title?.trim() || input.interaction.summary?.trim();
  if (detail) lines.push("", detail);
  lines.push("", `Open: ${buildIssueUrl(input.issue)}`);
  return lines.join("\n");
}

/**
 * Hermes home resolution mirrors the channels dashboard, but prefers the
 * checkout that actually has a channel directory (the live gateway home).
 */
export function resolveHermesHome(): string | null {
  const candidates = [
    process.env.HERMES_HOME,
    path.resolve(process.cwd(), "..", "Mithuna-Agent"),
    path.resolve(process.cwd(), "..", "..", "Mithuna-Agent"),
    path.join(os.homedir(), ".hermes"),
    path.resolve(process.cwd(), "..", "hermes-agent"),
    path.resolve(process.cwd(), "..", "..", "hermes-agent"),
  ].filter((entry): entry is string => Boolean(entry && entry.trim()));

  let fallback: string | null = null;
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    if (fs.existsSync(path.join(candidate, "channel_directory.json"))) return candidate;
    if (
      !fallback &&
      (fs.existsSync(path.join(candidate, "config.yaml")) ||
        fs.existsSync(path.join(candidate, ".env")))
    ) {
      fallback = candidate;
    }
  }
  return fallback;
}

function resolveHermesCli(home: string): string | null {
  const explicit = process.env.HERMES_CLI?.trim();
  if (explicit) return explicit;
  const candidates =
    process.platform === "win32"
      ? [
          path.join(home, ".venv", "Scripts", "hermes.exe"),
          path.join(home, ".venv", "Scripts", "hermes.cmd"),
        ]
      : [path.join(home, ".venv", "bin", "hermes")];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function readJsonFileSafe(filePath: string): unknown | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch {
    return null;
  }
}

function connectedPlatforms(home: string): Set<string> {
  const state = readJsonFileSafe(path.join(home, "gateway_state.json")) as {
    platforms?: Record<string, { state?: string }>;
  } | null;
  const connected = new Set<string>();
  for (const [platform, value] of Object.entries(state?.platforms ?? {})) {
    if (value?.state === "connected") connected.add(platform.toLowerCase());
  }
  return connected;
}

/**
 * Targets for `hermes send`. One message per connected platform, using that
 * platform's home channel; non-Telegram platforms fall back to their first
 * discovered channel. Telegram is always attempted because it is the
 * human-in-the-loop surface even when the directory is DM-only.
 */
export function buildChannelTargets(
  directory: { platforms?: Record<string, unknown[]> } | null,
  connected: Set<string>,
): string[] {
  const targets: string[] = [];
  const platforms = directory?.platforms ?? {};
  const hasConnectionInfo = connected.size > 0;

  if (!hasConnectionInfo || connected.has("telegram") || Object.keys(platforms).length === 0) {
    targets.push("telegram");
  }

  for (const [platform, entries] of Object.entries(platforms)) {
    if (platform === "telegram") continue;
    if (hasConnectionInfo && !connected.has(platform)) continue;
    if (!Array.isArray(entries) || entries.length === 0) continue;
    const first = entries[0] as { id?: string; name?: string } | null;
    const channel = first?.id || first?.name;
    if (channel) targets.push(`${platform}:${channel}`);
  }

  return [...new Set(targets)];
}

async function sendViaHermes(
  home: string,
  cli: string,
  target: string,
  message: string,
): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(
      cli,
      ["send", "--to", target, "--json", message],
      {
        env: { ...process.env, HERMES_HOME: home },
        timeout: 20000,
        maxBuffer: 1024 * 1024,
        windowsHide: true,
      },
    );
    const parsed = JSON.parse(stdout) as { success?: boolean; error?: string };
    if (parsed.success === false) {
      logger.warn({ target, error: parsed.error }, "approval notification delivery failed");
      return false;
    }
    logger.info({ target }, "approval notification delivered");
    return true;
  } catch (err) {
    logger.warn({ err, target }, "approval notification delivery failed");
    return false;
  }
}

async function sendChannelNotifications(message: string): Promise<number> {
  const home = resolveHermesHome();
  if (!home) {
    logger.debug("approval notification skipped: no Hermes home found");
    return 0;
  }
  const cli = resolveHermesCli(home);
  if (!cli) {
    logger.debug({ home }, "approval notification skipped: Hermes CLI not found");
    return 0;
  }

  const directory = readJsonFileSafe(path.join(home, "channel_directory.json")) as {
    platforms?: Record<string, unknown[]>;
  } | null;
  const targets = buildChannelTargets(directory, connectedPlatforms(home));
  if (targets.length === 0) return 0;

  const results = await Promise.allSettled(
    targets.map((target) => sendViaHermes(home, cli, target, message)),
  );
  return results.filter(
    (result) => result.status === "fulfilled" && result.value === true,
  ).length;
}

/**
 * Post the approval request into the standing Board Operations issue, which is
 * the anchor for Board Chat. The `board-concierge` author sentinel makes the
 * UI render it as an assistant bubble in the room.
 */
async function postBoardChatNotification(input: ApprovalNotificationInput): Promise<boolean> {
  const svc = issueService(input.db);
  const boardIssue =
    (await svc.list(input.companyId, { q: BOARD_OPERATIONS_TITLE })).find(
      (issue) =>
        issue.title.startsWith(BOARD_OPERATIONS_TITLE) &&
        issue.status !== "done" &&
        issue.status !== "cancelled",
    ) ??
    (await svc.create(input.companyId, {
      title: BOARD_OPERATIONS_TITLE,
      description: "Standing issue for board concierge conversations and decision log",
      status: "todo",
      priority: "medium",
    }));

  const body = [
    `**Approval needed — ${input.issue.identifier}**`,
    `**${input.issue.title}**`,
    "",
    input.interaction.title?.trim() ||
      input.interaction.summary?.trim() ||
      "An agent is waiting for your decision.",
    "",
    `[Open the issue](${buildIssueUrl(input.issue)})`,
  ].join("\n");

  const rows: IssueCommentMetadata["sections"][number]["rows"] = [
    {
      type: "issue_link",
      issueId: input.issue.id,
      identifier: input.issue.identifier,
      title: input.issue.title,
    },
    { type: "key_value", label: "Request", value: input.interaction.kind },
    { type: "key_value", label: "Interaction", value: input.interaction.id },
  ];
  if (input.interaction.title?.trim()) {
    rows.push({ type: "key_value", label: "Title", value: input.interaction.title.trim() });
  }
  if (input.interaction.summary?.trim()) {
    rows.push({ type: "key_value", label: "Summary", value: input.interaction.summary.trim() });
  }

  await svc.addComment(
    boardIssue.id,
    body,
    { userId: "board-concierge" },
    {
      presentation: {
        kind: "system_notice",
        tone: "warning",
        title: "Approval needed",
        detailsDefaultOpen: true,
      },
      metadata: {
        version: 1,
        sections: [{ title: "Decision requested", rows }],
      },
    },
  );
  return true;
}

async function agentNameFor(
  db: Db,
  agentId: string | null | undefined,
): Promise<string | null> {
  if (!agentId) return null;
  const row = await db
    .select({ name: agents.name })
    .from(agents)
    .where(eq(agents.id, agentId))
    .then((rows) => rows[0] ?? null);
  return row?.name ?? null;
}

/**
 * Fan an approval request out to the board chat and every connected Hermes
 * channel. Best-effort: never throws into the interaction route.
 */
export async function notifyApprovalRequested(
  input: ApprovalNotificationInput,
): Promise<{ boardChat: boolean; channels: number }> {
  if (!isHumanApprovalInteractionKind(input.interaction.kind)) {
    return { boardChat: false, channels: 0 };
  }
  if (notifiedInteractionIds.has(input.interaction.id)) {
    return { boardChat: false, channels: 0 };
  }
  notifiedInteractionIds.add(input.interaction.id);
  if (notifiedInteractionIds.size > MAX_DEDUPE_ENTRIES) {
    notifiedInteractionIds.clear();
    notifiedInteractionIds.add(input.interaction.id);
  }

  try {
    const agentName = await agentNameFor(
      input.db,
      input.interaction.createdByAgentId ?? input.agentId,
    );
    const message = formatApprovalMessage({
      issue: input.issue,
      interaction: input.interaction,
      agentName,
    });

    const [boardResult, channelCount] = await Promise.all([
      postBoardChatNotification(input).catch((err) => {
        logger.warn({ err, issueId: input.issue.id }, "board chat approval notification failed");
        return false;
      }),
      sendChannelNotifications(message).catch((err) => {
        logger.warn({ err, issueId: input.issue.id }, "channel approval notification failed");
        return 0;
      }),
    ]);

    return { boardChat: boardResult, channels: channelCount };
  } catch (err) {
    logger.warn({ err, issueId: input.issue.id }, "approval notification failed");
    return { boardChat: false, channels: 0 };
  }
}
