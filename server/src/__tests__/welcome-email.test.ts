import { afterEach, describe, expect, it, vi } from "vitest";
import { sendTeamAssignmentEmail } from "../services/welcome-email.js";

const logger = {
  warn: vi.fn(),
  info: vi.fn(),
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("sendTeamAssignmentEmail", () => {
  it("sends team, project, and agent assignment data through Patra", async () => {
    vi.stubEnv("PATRA_API_USER", "api-user");
    vi.stubEnv("PATRA_API_PASSWORD", "api-pass");
    vi.stubEnv("PATRA_WELCOME_TEMPLATE_ID", "42");
    vi.stubEnv("PATRA_API_URL", "https://patra.test");
    vi.stubEnv("PAPERCLIP_PUBLIC_URL", "https://panel.test");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => "",
    });
    vi.stubGlobal("fetch", fetchMock);

    const sent = await sendTeamAssignmentEmail(
      {
        email: "human@example.com",
        name: "Human",
        companyName: "Addies",
        teamName: "Fulfillment & Logistics",
        projectNames: ["Fulfillment & Logistics"],
        agentNames: ["Arjun"],
        membershipRole: "member",
      },
      logger,
    );

    expect(sent).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://patra.test/api/tx",
      expect.objectContaining({ method: "POST" }),
    );
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.subscriber_emails).toEqual(["human@example.com"]);
    expect(body.template_id).toBe(42);
    expect(body.data).toMatchObject({
      name: "Human",
      company_name: "Addies",
      team_name: "Fulfillment & Logistics",
      project_names: "Fulfillment & Logistics",
      agent_names: "Arjun",
      assignment:
        "Team: Fulfillment & Logistics · Projects: Fulfillment & Logistics · Agents: Arjun",
      login_url: "https://panel.test/",
    });
    expect(body.data.role).toContain("Fulfillment & Logistics");
  });

  it("is a no-op when Patra is not configured", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const sent = await sendTeamAssignmentEmail(
      {
        email: "human@example.com",
        teamName: "Executive",
        projectNames: [],
        agentNames: [],
      },
      logger,
    );

    expect(sent).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
