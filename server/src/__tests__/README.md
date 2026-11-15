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
