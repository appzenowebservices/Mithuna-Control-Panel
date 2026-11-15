import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createServicesMock } from "./helpers/services-mock.js";

const SERVICES_INDEX_PATH = fileURLToPath(new URL("../services/index.ts", import.meta.url));

/**
 * Every `export { a, b } from "./x.js"` value export whose name looks like a
 * service factory. Type-only entries (`type X`) are skipped.
 */
function exportedServiceFactoryNames(source: string): string[] {
  const names = new Set<string>();
  for (const block of source.matchAll(/export\s*\{([^}]*)\}\s*from/g)) {
    for (const rawEntry of block[1].split(",")) {
      const entry = rawEntry.trim();
      if (!entry || entry.startsWith("type ")) continue;
      const name = entry.split(/\s+as\s+/).pop()?.trim();
      if (name?.endsWith("Service")) names.add(name);
    }
  }
  return [...names].sort();
}

describe("createServicesMock", () => {
  it("stubs every service factory exported by services/index.ts", () => {
    const expected = exportedServiceFactoryNames(readFileSync(SERVICES_INDEX_PATH, "utf8"));

    // Guard the guard: if the parser silently stops matching, this fails loudly.
    expect(expected.length).toBeGreaterThan(40);
    expect(expected).toContain("agentMemoryService");

    const mock = createServicesMock();
    const missing = expected.filter((name) => typeof mock[name] !== "function");

    expect(
      missing,
      `services/index.ts exports service factories that createServicesMock() does not stub: ${missing.join(", ")}`,
    ).toEqual([]);
  });

  it("lets a suite override any default stub", () => {
    const marker = () => ({ suiteSpecific: true });

    expect(createServicesMock({ companyService: marker }).companyService).toBe(marker);
  });
});
