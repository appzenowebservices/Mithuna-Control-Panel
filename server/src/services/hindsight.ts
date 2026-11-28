// buddhi / Hindsight — the only memory backend for Mithuna agents.
//
// Hermes owns retain/recall (plugins/memory/hindsight). Paperclip reads the
// same bank so the board and the 3D panel can surface what an agent learned.
// This service is intentionally read-mostly: it proxies Hindsight's REST API
// and never writes to the bank, so the agent runtime stays the single writer.
//
// Bank convention (must match the Hermes provider's
// `bank_id_template: "{project}-{user}"` resolution):
//   project = HINDSIGHT_PROJECT (default "mithuna")
//   user_id = "<companyId>:<agentId>"
//   bank    = "<project>-<companyId>-<agentId>"
//
// One buddhi/Hindsight deployment serves several projects; the tenant
// extension isolates each project into its own Postgres schema + API key,
// and the project prefix keeps even a misconfigured key from colliding banks.

export interface HindsightConfig {
  baseUrl: string;
  apiKey: string;
  project: string;
  timeoutMs: number;
}

export interface HindsightBankStats {
  bank_id?: string;
  [key: string]: unknown;
}

export interface HindsightRecallResult {
  results?: unknown[];
  [key: string]: unknown;
}

const DEFAULT_BASE_URL = "http://hindsight-app:8888";
const DEFAULT_PROJECT = "mithuna";
const DEFAULT_TIMEOUT_MS = 12_000;

export function resolveHindsightConfig(env: NodeJS.ProcessEnv = process.env): HindsightConfig {
  const baseUrl = (env.HINDSIGHT_API_URL ?? DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  const timeout = Number(env.HINDSIGHT_TIMEOUT_MS ?? "");
  return {
    baseUrl: baseUrl || DEFAULT_BASE_URL,
    apiKey: (env.HINDSIGHT_API_KEY ?? "").trim(),
    project: (env.HINDSIGHT_PROJECT ?? DEFAULT_PROJECT).trim() || DEFAULT_PROJECT,
    timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : DEFAULT_TIMEOUT_MS,
  };
}

/**
 * Mirror of the Hermes provider's `_sanitize_bank_segment`.
 * Keeps alphanumerics, dash and underscore; everything else collapses to one
 * dash. Bank IDs are URL path segments, so both sides must agree exactly.
 */
export function sanitizeBankSegment(value: string): string {
  if (!value) return "";
  let out = "";
  let prevDash = false;
  for (const ch of String(value)) {
    if (/[a-zA-Z0-9_-]/.test(ch)) {
      out += ch;
      prevDash = false;
    } else if (!prevDash) {
      out += "-";
      prevDash = true;
    }
  }
  return out.replace(/^[-_]+|[-_]+$/g, "");
}

/** Resolve the per-project, per-(company, agent) Hindsight bank. */
export function memoryBankId(project: string, companyId: string, agentId: string): string {
  const projectSegment = sanitizeBankSegment(project) || DEFAULT_PROJECT;
  const user = sanitizeBankSegment(`${companyId}:${agentId}`);
  const rendered = `${projectSegment}-${user}`;
  return rendered
    .replace(/-{2,}/g, "-")
    .replace(/_{2,}/g, "_")
    .replace(/^[-_]+|[-_]+$/g, "") || DEFAULT_PROJECT;
}

export class HindsightError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "HindsightError";
  }
}

type FetchLike = typeof fetch;

async function requestJson<T>(
  config: HindsightConfig,
  path: string,
  init: RequestInit = {},
  fetchImpl: FetchLike = fetch,
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(init.body ? { "Content-Type": "application/json" } : {}),
    ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
  };
  let res: Response;
  try {
    res = await fetchImpl(`${config.baseUrl}${path}`, {
      ...init,
      headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  } catch (err) {
    throw new HindsightError(
      `Hindsight unreachable at ${config.baseUrl}: ${err instanceof Error ? err.message : String(err)}`,
      503,
    );
  }
  const text = await res.text();
  if (!res.ok) {
    throw new HindsightError(
      `Hindsight ${res.status} for ${path}${text ? `: ${text.slice(0, 300)}` : ""}`,
      res.status,
    );
  }
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HindsightError(`Hindsight returned non-JSON for ${path}`, 502);
  }
}

export interface HindsightService {
  bankId(companyId: string, agentId: string): string;
  stats(bankId: string): Promise<HindsightBankStats>;
  listMemories(bankId: string, input?: { limit?: number; offset?: number; search?: string; type?: string }): Promise<unknown>;
  recall(bankId: string, input: { query: string; budget?: string; maxTokens?: number; types?: string[] }): Promise<HindsightRecallResult>;
  reflect(bankId: string, input: { query: string; budget?: string; context?: string }): Promise<unknown>;
}

export function hindsightService(
  config: HindsightConfig = resolveHindsightConfig(),
  fetchImpl: FetchLike = fetch,
): HindsightService {
  const bankPath = (bankId: string) => `/v1/default/banks/${encodeURIComponent(bankId)}`;
  return {
    bankId: (companyId, agentId) => memoryBankId(config.project, companyId, agentId),

    stats(bankId) {
      return requestJson<HindsightBankStats>(config, `${bankPath(bankId)}/stats`, {}, fetchImpl);
    },

    listMemories(bankId, input = {}) {
      const params = new URLSearchParams();
      params.set("limit", String(Math.min(Math.max(input.limit ?? 25, 1), 100)));
      params.set("offset", String(Math.max(input.offset ?? 0, 0)));
      if (input.search) params.set("q", input.search);
      if (input.type) params.set("type", input.type);
      return requestJson<unknown>(config, `${bankPath(bankId)}/memories/list?${params.toString()}`, {}, fetchImpl);
    },

    recall(bankId, input) {
      return requestJson<HindsightRecallResult>(
        config,
        `${bankPath(bankId)}/memories/recall`,
        {
          method: "POST",
          body: JSON.stringify({
            query: input.query,
            budget: input.budget ?? "mid",
            ...(input.maxTokens ? { max_tokens: input.maxTokens } : {}),
            ...(input.types?.length ? { types: input.types } : {}),
          }),
        },
        fetchImpl,
      );
    },

    reflect(bankId, input) {
      return requestJson<unknown>(
        config,
        `${bankPath(bankId)}/reflect`,
        {
          method: "POST",
          body: JSON.stringify({
            query: input.query,
            budget: input.budget ?? "low",
            ...(input.context ? { context: input.context } : {}),
          }),
        },
        fetchImpl,
      );
    },
  };
}
