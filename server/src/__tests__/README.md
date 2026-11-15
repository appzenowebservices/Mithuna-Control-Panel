# Server Tests

Server tests that need a real PostgreSQL process must use
`./helpers/embedded-postgres.ts` instead of constructing `embedded-postgres`
directly.

The shared helper creates a throwaway data directory and a reserved-safe
loopback port for each test database. This protects the live Paperclip
control-plane Postgres from server vitest runs; see PAP-2033 for the incident
that introduced this guard.

Route suites that mock `../services/index.js` must build the mock with
`./helpers/services-mock.js`:

```ts
vi.mock("../services/index.js", () => createServicesMock({ agentService: () => mockAgentService }));
```

A hand-rolled factory only stubs the exports that existed when it was written,
so it breaks at request time as soon as a route imports one more service
(`No "xService" export is defined on the "../services/index.js" mock`).
`services-mock-coverage.test.ts` fails the suite when `services/index.ts` gains
a `*Service` export that the helper does not stub.

The first import of `../adapters/index.js` in a suite evaluates the adapter
registry bootstrap, which loads external adapter plugins from the operator's
`~/.paperclip/adapter-plugins.json` and compiles those packages from disk. That
cost is machine-dependent (seconds on Windows/NTFS) and lands inside whichever
hook or test happens to import the registry first, where it reads as a spurious
timeout. Suites that do not assert on plugin loading should stub the store with
`./helpers/adapter-plugin-store-mock.js` and warm the registry once in
`beforeAll` with an explicit timeout:

```ts
vi.mock("../services/adapter-plugin-store.js", () => emptyAdapterPluginStore());

beforeAll(async () => {
  await import("../adapters/index.js");
}, 120_000);
```

Suites that `vi.resetModules()` in `beforeEach` and then `importActual` the route
graph should warm that graph in the same `beforeAll`:

```ts
beforeAll(async () => {
  await Promise.all([
    import("../adapters/index.js"),
    vi.importActual("../routes/agents.js"),
    vi.importActual("../middleware/index.js"),
  ]);
}, 120_000);
```

`resetModules` drops the module registry but keeps Vite's transform cache, so
the warm import is what stops the first test from also paying for the transform
of `routes/agents.ts` and `middleware/index.ts` (several seconds on a cold
Windows/NTFS checkout, well past the 5s default test timeout).

See `agent-adapter-validation-routes.test.ts` and
`agent-test-environment-routes.test.ts`. Suites that do exercise plugin loading
keep their own store mock (`adapter-routes.test.ts`).
