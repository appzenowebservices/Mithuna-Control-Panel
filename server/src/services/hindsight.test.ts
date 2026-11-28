import { describe, expect, it, vi } from "vitest";
import {
  HindsightError,
  hindsightService,
  memoryBankId,
  resolveHindsightConfig,
  sanitizeBankSegment,
} from "./hindsight.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("sanitizeBankSegment", () => {
  it("keeps alphanumerics, dash and underscore", () => {
    expect(sanitizeBankSegment("Company_1-agent-2")).toBe("Company_1-agent-2");
  });

  it("collapses URL-unsafe runs to one dash and trims edges", () => {
    expect(sanitizeBankSegment(":company//1::agent 2:")).toBe("company-1-agent-2");
    expect(sanitizeBankSegment("--abc--")).toBe("abc");
  });
});

describe("memoryBankId", () => {
  it("matches the Hermes {project}-{user} bank_id_template resolution", () => {
    expect(memoryBankId("mithuna", "company-1", "agent-2")).toBe(
      "mithuna-company-1-agent-2",
    );
    expect(memoryBankId("kaalvanta", "company-1", "agent-2")).toBe(
      "kaalvanta-company-1-agent-2",
    );
  });

  it("degrades to the project prefix when identity is empty", () => {
    expect(memoryBankId("addies", "", "")).toBe("addies");
  });
});

describe("resolveHindsightConfig", () => {
  it("defaults to the compose service name and strips trailing slashes", () => {
    expect(resolveHindsightConfig({} as NodeJS.ProcessEnv)).toEqual({
      baseUrl: "http://hindsight-app:8888",
      apiKey: "",
      project: "mithuna",
      timeoutMs: 12_000,
    });
    expect(
      resolveHindsightConfig({ HINDSIGHT_API_URL: "http://localhost:8888/" } as NodeJS.ProcessEnv).baseUrl,
    ).toBe("http://localhost:8888");
    expect(
      resolveHindsightConfig({ HINDSIGHT_PROJECT: "kaalvanta" } as NodeJS.ProcessEnv).project,
    ).toBe("kaalvanta");
  });
});

describe("hindsightService", () => {
  it("reads stats with bearer auth", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe("http://hindsight.test/v1/default/banks/mithuna-c-a/stats");
      expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer secret");
      return jsonResponse({ bank_id: "mithuna-c-a", total_nodes: 3 });
    });
    const svc = hindsightService(
      { baseUrl: "http://hindsight.test", apiKey: "secret", project: "mithuna", timeoutMs: 1000 },
      fetchImpl as unknown as typeof fetch,
    );
    await expect(svc.stats("mithuna-c-a")).resolves.toEqual({
      bank_id: "mithuna-c-a",
      total_nodes: 3,
    });
  });

  it("posts recall with budget and types", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(init?.method).toBe("POST");
      expect(JSON.parse(String(init?.body))).toEqual({
        query: "what happened",
        budget: "mid",
        types: ["observation"],
      });
      return jsonResponse({ results: [{ id: "1", text: "learned" }] });
    });
    const svc = hindsightService(
      { baseUrl: "http://hindsight.test", apiKey: "", project: "mithuna", timeoutMs: 1000 },
      fetchImpl as unknown as typeof fetch,
    );
    await expect(svc.recall("bank", { query: "what happened", types: ["observation"] }))
      .resolves.toEqual({ results: [{ id: "1", text: "learned" }] });
  });

  it("wraps connection failures as 503 HindsightError", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const svc = hindsightService(
      { baseUrl: "http://hindsight.test", apiKey: "", project: "mithuna", timeoutMs: 1000 },
      fetchImpl as unknown as typeof fetch,
    );
    await expect(svc.stats("bank")).rejects.toMatchObject({
      name: "HindsightError",
      status: 503,
    });
    await expect(svc.stats("bank")).rejects.toBeInstanceOf(HindsightError);
  });
});
