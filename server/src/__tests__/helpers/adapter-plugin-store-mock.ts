import os from "node:os";
import { vi } from "vitest";

/**
 * Empty stub for a `vi.mock("../services/adapter-plugin-store.js", ...)` factory.
 *
 * `adapters/registry.js` loads external adapter plugins from the operator's
 * `~/.paperclip/adapter-plugins.json` when it is first imported and compiles
 * those packages from disk. On a cold Windows/NTFS checkout that costs seconds
 * and lands inside whichever hook or test imports the registry first, which
 * shows up as a spurious 5s/10s timeout in suites that have nothing to do with
 * plugin loading.
 *
 * Suites that do not assert on plugin loading should keep the store empty:
 *
 * ```ts
 * vi.mock("../services/adapter-plugin-store.js", () => emptyAdapterPluginStore());
 * ```
 *
 * Pair it with a `beforeAll` that imports `../adapters/index.js` (see
 * `agent-adapter-validation-routes.test.ts`) so the remaining transform/eval
 * cost is paid once, outside the default hook timeout. Suites that exercise
 * plugin loading supply their own store mock (see `adapter-routes.test.ts`).
 */
export function emptyAdapterPluginStore() {
  return {
    listAdapterPlugins: () => [],
    addAdapterPlugin: vi.fn(),
    removeAdapterPlugin: () => false,
    getAdapterPluginByType: () => undefined,
    getAdapterPluginsDir: () => os.tmpdir(),
    getDisabledAdapterTypes: () => [],
    isAdapterDisabled: () => false,
    setAdapterDisabled: () => false,
  };
}
