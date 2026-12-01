import { test, expect } from "@playwright/test";

const ORIGIN = `http://127.0.0.1:${process.env.PAPERCLIP_E2E_PORT ?? 3199}`;
test.use({ extraHTTPHeaders: { Origin: ORIGIN } });

// Governed creation contract: a company created through any route carries the
// same provenance columns and an activity entry that names its source.
test.describe("governed company creation", () => {
  test("UI and API sources stamp identical provenance shapes", async ({ request }) => {
    const signIn = await request.post("/api/auth/sign-in/email", {
      data: { email: "e2e-admin@local.test", password: "E2e!Admin2026" },
    });
    expect(signIn.status()).toBe(200);

    const stamp = Date.now();
    const uiResponse = await request.post("/api/companies", {
      data: { name: `Parity UI ${stamp}` },
      headers: { "x-paperclip-creation-source": "ui" },
    });
    expect(uiResponse.status()).toBe(201);
    const uiCompany = await uiResponse.json();

    const apiResponse = await request.post("/api/companies", {
      data: { name: `Parity API ${stamp}` },
      headers: {
        "x-paperclip-creation-source": "api",
        "x-paperclip-ai-model": "contract-test-model",
      },
    });
    expect(apiResponse.status()).toBe(201);
    const apiCompany = await apiResponse.json();

    for (const company of [uiCompany, apiCompany]) {
      expect(company.createdByKind).toBe("human");
      expect(typeof company.createdByActorId).toBe("string");
      expect(company.createdByActorId.length).toBeGreaterThan(0);
      expect(company.createdBySource).toBeTruthy();
    }

    expect(uiCompany.createdBySource).toBe("ui");
    expect(apiCompany.createdBySource).toBe("api");

    const activity = await request.get(`/api/companies/${uiCompany.id}/activity`);
    expect(activity.ok()).toBeTruthy();
    const activityBody = await activity.json();
    const entries = Array.isArray(activityBody) ? activityBody : (activityBody.items ?? activityBody.activity ?? []);
    const created = entries.find((entry: { action?: string }) => entry.action === "company.created");
    expect(created).toBeTruthy();
    expect(created.details?.createdByKind).toBe("human");
    expect(created.details?.createdBySource).toBe("ui");
  });
});
