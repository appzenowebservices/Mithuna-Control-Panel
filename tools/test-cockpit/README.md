# Paperclip Test Cockpit

Self-service runner for the panel's Playwright suites. It discovers specs from
`tests/e2e` and `tests/release-smoke`, runs one on demand, and keeps the output
and JSON summary in a local SQLite database.

## Quickstart

```powershell
# from the repo root
pnpm test:cockpit
# -> http://127.0.0.1:4750
```

Requires Node >= 22.5 (uses the built-in `node:sqlite`).

## What it does

| Endpoint | Purpose |
|---|---|
| `GET /api/state` | Suites, discovered specs, currently running runs, totals |
| `POST /api/run` | `{ "spec": "<suite>:<file>.spec.ts" }` → starts a Playwright run |
| `GET /api/history?limit=75` | Recent runs (status, duration, output, summary) |
| `GET /api/run/:id` | Single run |
| `GET /api/artifact?path=…` | Files under `test-results/` |
| `GET /api/stats` | Aggregate pass/fail counts |

- **e2e-dev** runs with `tests/e2e/playwright.config.ts`, which boots a
  throwaway local instance.
- **release-smoke** runs with `tests/release-smoke/playwright.config.ts`
  against the configured live target.
- Every run writes a JSON report to `test-results/<runId>.json`; the cockpit
  stores the tail of stdout/stderr too, so failures are inspectable without
  re-running.

## Safety

- Binds to `127.0.0.1` by default.
- Set `TEST_COCKPIT_TOKEN` to require `x-cockpit-token` (or `?token=`) for
  starting runs.
- Artifact reads are restricted to the repo's `test-results/` folder.

## Notes

- Browsers must be installed for the Playwright version in the repo
  (`pnpm exec playwright install chromium`).
- The database lives at `tools/test-cockpit/data/test-cockpit.db` (gitignored).
- This is a developer/ops cockpit, not a public panel page.
