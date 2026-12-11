import { useMemo } from "react";
import { ArrowUpRight, BellRing, ChevronDown, ChevronUp } from "lucide-react";
import type { IssueCommentMetadata } from "@paperclipai/shared";
import { Link } from "@/lib/router";
import { cn } from "@/lib/utils";
import { MarkdownBody } from "./MarkdownBody";

export type ChatIssue = {
  id: string;
  identifier: string | null;
  title: string;
  status: string;
};

const STATUS_STYLES: Record<string, string> = {
  done: "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  blocked: "border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  in_progress: "border-blue-500/25 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  in_review: "border-violet-500/25 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  todo: "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  backlog: "border-border bg-muted text-muted-foreground",
  cancelled: "border-border bg-muted text-muted-foreground",
};

function statusLabel(status: string): string {
  return status.replaceAll("_", " ");
}

function statusStyle(status: string): string {
  return STATUS_STYLES[status] ?? STATUS_STYLES.backlog;
}

/** Pull only issue identifiers that exist in the loaded company issue list. */
export function extractIssueRefs(body: string, issues: ChatIssue[]): string[] {
  const known = new Set(
    issues.map((issue) => issue.identifier).filter((id): id is string => Boolean(id)),
  );
  const matches = body.match(/\b[A-Z]{2,}-\d+\b/g) ?? [];
  return [...new Set(matches.filter((id) => known.has(id)))];
}

/** Plain-text preview for long agent reports; keeps the room conversational. */
export function previewMarkdown(body: string, maxChars = 320): string {
  const text = body
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_`>#]/g, "")
    .replace(/\n{2,}/g, "\n")
    .trim();
  return text.length > maxChars ? `${text.slice(0, maxChars).trimEnd()}…` : text;
}

export function IssueLinkCard({ issue }: { issue: ChatIssue }) {
  if (!issue.identifier) return null;
  return (
    <Link
      to={`/issues/${issue.identifier}`}
      className="group flex w-full max-w-sm flex-col gap-1 rounded-xl border-2 border-border/70 bg-card p-2.5 text-left shadow-md transition-colors hover:border-primary/40 hover:bg-accent/40"
    >
      <span className="flex items-center gap-2">
        <span className="text-xs font-bold tracking-wide text-foreground">
          {issue.identifier}
        </span>
        <span
          className={cn(
            "rounded-full border px-1.5 py-0.5 text-[9px] font-semibold capitalize",
            statusStyle(issue.status),
          )}
        >
          {statusLabel(issue.status)}
        </span>
      </span>
      <span className="line-clamp-2 text-[13px] font-medium text-muted-foreground group-hover:text-foreground">
        {issue.title}
      </span>
    </Link>
  );
}

export function BoardChatMessageBody({
  body,
  issues,
  markdownClassName,
  expanded,
  onToggle,
}: {
  body: string;
  issues: ChatIssue[];
  markdownClassName: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const refs = useMemo(() => extractIssueRefs(body, issues), [body, issues]);
  const shouldCollapse = body.length > 600 || refs.length >= 3;
  const showFull = expanded || !shouldCollapse;

  return (
    <div className="space-y-2">
      {showFull ? (
        <MarkdownBody className={markdownClassName}>{body}</MarkdownBody>
      ) : (
        <p className="whitespace-pre-line text-sm leading-relaxed text-foreground/90">
          {previewMarkdown(body)}
        </p>
      )}

      {shouldCollapse ? (
        <button
          type="button"
          onClick={onToggle}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-foreground/70 transition-colors hover:text-foreground"
        >
          {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          {expanded ? "Show less" : "Show full message"}
        </button>
      ) : null}

      {refs.length > 0 ? (
        <div className="flex flex-wrap gap-2 pt-0.5">
          {refs.slice(0, 3).map((identifier) => {
            const issue = issues.find((entry) => entry.identifier === identifier);
            return issue ? <IssueLinkCard key={identifier} issue={issue} /> : null;
          })}
        </div>
      ) : null}
    </div>
  );
}

const REQUEST_LABELS: Record<string, string> = {
  request_confirmation: "Approval needed",
  request_checkbox_confirmation: "Choose options",
  ask_user_questions: "Answer questions",
  suggest_tasks: "Review tasks",
};

/**
 * The server posts approval requests as `system_notice` comments with
 * `issue_link` + `key_value` metadata. Render that as a compact decision card
 * instead of dumping the notification body into the room.
 */
export function BoardChatApprovalNotice({
  body,
  metadata,
  issues,
}: {
  body: string;
  metadata: IssueCommentMetadata | null;
  issues: ChatIssue[];
}) {
  const rows = metadata?.sections?.flatMap((section) => section.rows) ?? [];
  const issueRow = rows.find((row) => row.type === "issue_link");
  const requestRow = rows.find(
    (row) => row.type === "key_value" && row.label === "Request",
  );
  const titleRow = rows.find(
    (row) => row.type === "key_value" && row.label === "Title",
  );
  const summaryRow = rows.find(
    (row) => row.type === "key_value" && row.label === "Summary",
  );

  const lines = body.split("\n").map((line) => line.trim()).filter(Boolean);
  const fallbackIdentifier = body.match(/\b[A-Z]{2,}-\d+\b/)?.[0] ?? "";
  const identifier =
    (issueRow?.type === "issue_link" ? issueRow.identifier : null) ?? fallbackIdentifier;
  const issue = issues.find((entry) => entry.identifier === identifier);
  const requestKind =
    requestRow?.type === "key_value" ? requestRow.value : "request_confirmation";
  const label = REQUEST_LABELS[requestKind] ?? "Decision requested";
  const issueTitle =
    issue?.title ??
    (issueRow?.type === "issue_link" ? issueRow.title : null) ??
    lines[1]?.replaceAll("**", "") ??
    identifier;
  const prompt =
    (titleRow?.type === "key_value" ? titleRow.value : null) ??
    (summaryRow?.type === "key_value" ? summaryRow.value : null) ??
    lines[2]?.replaceAll("**", "") ??
    "";

  return (
    <div className="w-full max-w-md rounded-2xl border-2 border-amber-500/40 bg-card p-3 shadow-md">
      <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.12em] text-amber-700 dark:text-amber-300">
        <BellRing className="h-3.5 w-3.5" />
        {label}
      </div>
      <div className="mt-1.5 text-[15px] font-bold text-foreground">{issueTitle}</div>
      <div className="mt-0.5 text-[11px] font-medium text-muted-foreground">
        {identifier}
        {issue ? ` · ${statusLabel(issue.status)}` : ""}
      </div>
      {prompt ? (
        <div className="mt-1.5 text-[13px] font-medium leading-relaxed text-foreground/80">{prompt}</div>
      ) : null}
      {identifier ? (
        <Link
          to={`/issues/${identifier}`}
          className="mt-2.5 inline-flex items-center gap-1 rounded-full bg-amber-600 px-3.5 py-1.5 text-[11px] font-semibold text-white shadow-sm transition-colors hover:bg-amber-700"
        >
          Review & decide
          <ArrowUpRight className="h-3 w-3" />
        </Link>
      ) : null}
    </div>
  );
}
