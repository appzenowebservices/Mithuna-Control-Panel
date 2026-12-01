import { describe, expect, it } from "vitest";
import { parseOpenCodeStdoutLine } from "./parse-stdout.js";

describe("parseOpenCodeStdoutLine", () => {
  it("parses opencode text events into assistant entries", () => {
    const entries = parseOpenCodeStdoutLine(
      JSON.stringify({ type: "text", part: { text: "hello world" } }),
      "2026-12-01T00:00:00.000Z",
    );
    expect(entries).toEqual([
      { kind: "assistant", ts: "2026-12-01T00:00:00.000Z", text: "hello world" },
    ]);
  });

  it("collapses truncated JSON event fragments instead of dumping raw logs", () => {
    const entries = parseOpenCodeStdoutLine(
      '{"type":"tool_use","sessionID":"ses_123","part":{"id":"prt_1","tool":"shell"',
      "2026-12-01T00:00:00.000Z",
    );
    expect(entries).toEqual([
      {
        kind: "system",
        ts: "2026-12-01T00:00:00.000Z",
        text: "partial opencode event (older log lines trimmed)",
      },
    ]);
  });

  it("keeps genuine non-JSON stdout", () => {
    const entries = parseOpenCodeStdoutLine("plain output", "2026-12-01T00:00:00.000Z");
    expect(entries).toEqual([
      { kind: "stdout", ts: "2026-12-01T00:00:00.000Z", text: "plain output" },
    ]);
  });

  it("summarises provider retries with their wait time", () => {
    const entries = parseOpenCodeStdoutLine(
      JSON.stringify({
        type: "retry",
        retryAfterMs: 38000,
        error: { status: 429, message: "Rate limit exceeded" },
      }),
      "2026-12-01T00:00:00.000Z",
    );
    expect(entries).toEqual([
      {
        kind: "system",
        ts: "2026-12-01T00:00:00.000Z",
        text: "provider retry (HTTP 429) in 38s",
      },
    ]);
  });
});
