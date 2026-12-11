import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildChannelTargets,
  buildIssueUrl,
  formatApprovalMessage,
  isHumanApprovalInteractionKind,
} from "../services/approval-notifications.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("isHumanApprovalInteractionKind", () => {
  it("matches the three human-decision interaction kinds", () => {
    expect(isHumanApprovalInteractionKind("request_confirmation")).toBe(true);
    expect(isHumanApprovalInteractionKind("request_checkbox_confirmation")).toBe(true);
    expect(isHumanApprovalInteractionKind("ask_user_questions")).toBe(true);
    expect(isHumanApprovalInteractionKind("suggest_tasks")).toBe(false);
  });
});

describe("formatApprovalMessage", () => {
  it("includes the issue, the agent, and a link", () => {
    vi.stubEnv("PAPERCLIP_PUBLIC_URL", "https://panel.example.com/");
    const message = formatApprovalMessage({
      issue: { id: "issue-1", identifier: "ADD-13", title: "Launch the storefront" },
      interaction: {
        id: "interaction-1",
        kind: "request_confirmation",
        title: "Approve the launch plan",
        summary: "Mira needs a yes/no before deploying.",
      },
      agentName: "Mira",
    });

    expect(message).toContain("ADD-13");
    expect(message).toContain("Launch the storefront");
    expect(message).toContain("Agent: Mira");
    expect(message).toContain("Approve the launch plan");
    expect(message).toContain("https://panel.example.com/ADD/issues/ADD-13");
  });

  it("falls back to the summary and omits the agent when unknown", () => {
    vi.stubEnv("PAPERCLIP_PUBLIC_URL", "http://localhost:3100");
    const message = formatApprovalMessage({
      issue: { id: "issue-1", identifier: "ADD-7", title: "Restore backups" },
      interaction: {
        id: "interaction-1",
        kind: "ask_user_questions",
        title: null,
        summary: "Which backup should we restore?",
      },
    });

    expect(message).not.toContain("Agent:");
    expect(message).toContain("Which backup should we restore?");
  });
});

describe("buildIssueUrl", () => {
  it("uses the identifier prefix and strips a trailing slash from the base URL", () => {
    vi.stubEnv("PAPERCLIP_PUBLIC_URL", "https://panel.example.com/");
    expect(buildIssueUrl({ identifier: "ADD-42" })).toBe(
      "https://panel.example.com/ADD/issues/ADD-42",
    );
  });
});

describe("buildChannelTargets", () => {
  it("targets the Telegram home channel and one channel per other connected platform", () => {
    const targets = buildChannelTargets(
      {
        platforms: {
          telegram: [{ id: "826516241", name: "Nischal", type: "dm" }],
          discord: [{ id: "123456", name: "#ops" }],
          slack: [{ id: "C999", name: "#general" }],
        },
      },
      new Set(["telegram", "discord"]),
    );

    expect(targets).toEqual(["telegram", "discord:123456"]);
  });

  it("falls back to Telegram when the directory is empty", () => {
    expect(buildChannelTargets(null, new Set(["telegram"]))).toEqual(["telegram"]);
  });

  it("skips platforms that are not connected", () => {
    const targets = buildChannelTargets(
      { platforms: { telegram: [{ id: "1" }], discord: [{ id: "2" }] } },
      new Set(["telegram"]),
    );
    expect(targets).toEqual(["telegram"]);
  });
});
