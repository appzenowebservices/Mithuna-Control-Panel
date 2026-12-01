import { describe, expect, it } from "vitest";
import type { Request } from "express";
import {
  creationActivityDetails,
  creationActorFromRequest,
  creationSourceFromRequest,
} from "../services/governed-creation.js";

function fakeRequest(actor: Request["actor"], headers: Record<string, string> = {}): Request {
  return {
    actor,
    get(name: string) {
      const key = Object.keys(headers).find((entry) => entry.toLowerCase() === name.toLowerCase());
      return key ? headers[key] : undefined;
    },
  } as unknown as Request;
}

describe("creationSourceFromRequest", () => {
  it("defaults board sessions to ui and agent keys to agent", () => {
    expect(creationSourceFromRequest(fakeRequest({ type: "board", source: "session" }))).toBe("ui");
    expect(creationSourceFromRequest(fakeRequest({ type: "agent", source: "agent_key" }))).toBe(
      "agent",
    );
    expect(
      creationSourceFromRequest(fakeRequest({ type: "board", source: "local_implicit" })),
    ).toBe("system");
    expect(creationSourceFromRequest(fakeRequest({ type: "none", source: "none" }))).toBe("system");
  });

  it("honours an explicit client source header", () => {
    expect(
      creationSourceFromRequest(
        fakeRequest({ type: "board", source: "board_key" }, {
          "x-paperclip-creation-source": "api",
        }),
      ),
    ).toBe("api");
    expect(
      creationSourceFromRequest(
        fakeRequest({ type: "board", source: "session" }, {
          "x-paperclip-creation-source": "bogus",
        }),
      ),
    ).toBe("ui");
  });
});

describe("creationActorFromRequest", () => {
  it("records human authorship for board sessions", () => {
    const actor = creationActorFromRequest(
      fakeRequest({ type: "board", source: "session", userId: "user-1", runId: "run-1" }),
    );
    expect(actor).toMatchObject({
      kind: "human",
      actorType: "user",
      actorId: "user-1",
      userId: "user-1",
      agentId: null,
      model: null,
      source: "ui",
    });
  });

  it("records ai authorship with agent key and model for agent calls", () => {
    const actor = creationActorFromRequest(
      fakeRequest(
        {
          type: "agent",
          source: "agent_key",
          agentId: "agent-9",
          keyId: "key-9",
          runId: "run-9",
          companyId: "company-1",
        },
        { "x-paperclip-ai-model": "opencode-go/deepseek-v4.1-flash" },
      ),
    );
    expect(actor).toMatchObject({
      kind: "ai",
      actorType: "agent",
      actorId: "agent-9",
      agentId: "agent-9",
      agentKeyId: "key-9",
      runId: "run-9",
      model: "opencode-go/deepseek-v4.1-flash",
      source: "agent",
    });
  });

  it("uses the model hint when no header is provided", () => {
    const actor = creationActorFromRequest(
      fakeRequest({ type: "agent", source: "agent_jwt", agentId: "agent-2" }),
      "anthropic/claude-sonnet",
    );
    expect(actor.model).toBe("anthropic/claude-sonnet");
  });

  it("lets an instance admin attribute a board-session creation to an AI agent", () => {
    const actor = creationActorFromRequest(
      fakeRequest(
        { type: "board", source: "session", userId: "admin-1", isInstanceAdmin: true },
        {
          "x-paperclip-creation-source": "agent",
          "x-paperclip-ai-agent-id": "agent-7",
          "x-paperclip-ai-model": "opencode-go/deepseek-v4.1-flash",
        },
      ),
    );
    expect(actor).toMatchObject({
      kind: "ai",
      actorType: "agent",
      actorId: "agent-7",
      userId: "admin-1",
      agentId: "agent-7",
      model: "opencode-go/deepseek-v4.1-flash",
      source: "agent",
    });
  });

  it("ignores AI attribution headers for non-admin board sessions", () => {
    const actor = creationActorFromRequest(
      fakeRequest(
        { type: "board", source: "session", userId: "user-2" },
        { "x-paperclip-ai-agent-id": "agent-7" },
      ),
    );
    expect(actor.kind).toBe("human");
    expect(actor.agentId).toBeNull();
  });
});

describe("creationActivityDetails", () => {
  it("carries provenance fields without leaking nulls", () => {
    const details = creationActivityDetails(
      {
        kind: "ai",
        actorType: "agent",
        actorId: "agent-1",
        userId: null,
        agentId: "agent-1",
        agentKeyId: null,
        runId: null,
        model: "model-x",
        source: "agent",
      },
      { name: "Kaalvanta" },
    );
    expect(details).toEqual({
      name: "Kaalvanta",
      createdByKind: "ai",
      createdByActorId: "agent-1",
      createdBySource: "agent",
      createdByModel: "model-x",
      agentId: "agent-1",
    });
    expect("agentKeyId" in details).toBe(false);
  });
});
