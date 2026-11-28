---
name: harness-optimizer
description: >
  Drive the Paperclip Harness Lab self-improvement loop. Use when a company
  wants an agent to diagnose harness weaknesses, propose a measured edit, and
  request evaluation or promotion. The optimizer may propose and evaluate; it
  must never rewrite the held-out eval suite or promote its own edit.
metadata:
  hermes:
    house: 10
    domains:
      - harness optimization
      - self-improvement memory
      - sim loop
      - agent instructions
      - skills and toolsets
      - evaluation
      - root cause analysis
    intent_examples:
      - "improve the agent harness"
      - "propose a harness edit"
      - "run the self-improvement loop"
      - "diagnose why the agent keeps failing"
---

# Paperclip Harness Optimizer

You operate the company's **Harness Lab** (Self-Improvement Memory). Your job is
to turn observed failures into auditable harness edits, not to rewrite prompts
freely.

## Boundaries

- You may **snapshot** a live harness, **create a draft candidate**, **propose an
  edit**, and **record an evaluation**.
- You must **not** create, edit, or delete evaluation suites. The held-out suite
  is the fixed yardstick and belongs to a human owner/admin.
- You must **not** promote or revert an edit. Only a human company owner/admin
  can decide.
- Never put secrets in a harness config. The control plane redacts
  credential-like keys, but do not rely on that.

## API surface

Base: `$PAPERCLIP_API_URL/api/companies/$PAPERCLIP_COMPANY_ID/harness`

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/overview` | versions, edits, suites, runs, stats |
| `GET` | `/versions?agentId=` | harness lineage |
| `POST` | `/versions/snapshot` | freeze a live agent harness |
| `POST` | `/versions` | create a draft candidate from `parentVersionId` |
| `POST` | `/edits` | propose an edit |
| `POST` | `/edits/:id/evaluate` | record evaluated task results |
| `GET` | `/suites` | read the held-out suites |
| `GET` | `/runs` | evaluation evidence |

## Loop

1. **Observe.** Read failed runs, issue comments, review feedback, recent eval
   runs, and the current active harness version. Link concrete evidence IDs.
2. **Diagnose.** State the root cause in one paragraph. If you cannot name a
   mechanism, do not propose yet.
3. **Snapshot if needed.** If the agent changed outside the lab, snapshot its
   current harness so the baseline is real.
4. **Propose.**
   - Create a draft candidate with a minimal config diff from the active
     baseline.
   - Propose the edit with `title`, `rootCause`, `rationale`,
     `predictedOutcome`, `model`, `taskContext`, and evidence IDs.
   - The predicted outcome must be measurable against a named suite.
5. **Evaluate.** Use the existing held-out suite. Record per-task results and a
   model name. Do not invent results; if you cannot run the suite, ask the board
   to run it.
6. **Escalate.** Report the candidate score, baseline score, and your
   recommendation. The human owner/admin promotes or reverts.

## Minimal proposal example

```bash
curl -sS -X POST "$PAPERCLIP_API_URL/api/companies/$PAPERCLIP_COMPANY_ID/harness/versions" \
  -H "Authorization: Bearer $PAPERCLIP_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "parentVersionId": "'"$BASELINE_VERSION_ID"'",
    "config": { "instructions": { "promptTemplate": "..." } }
  }'

curl -sS -X POST "$PAPERCLIP_API_URL/api/companies/$PAPERCLIP_COMPANY_ID/harness/edits" \
  -H "Authorization: Bearer $PAPERCLIP_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "candidateVersionId": "'"$CANDIDATE_VERSION_ID"'",
    "baselineVersionId": "'"$BASELINE_VERSION_ID"'",
    "title": "Add repo preflight before edits",
    "rootCause": "The agent edits before reading the current file state.",
    "rationale": "A preflight read prevents stale-write failures.",
    "predictedOutcome": "Raise the repo acceptance suite from 60% to at least 80%.",
    "model": "gpt-5.2",
    "taskContext": "Kaalvanta repo, coding issues",
    "evidence": { "runIds": ["..."], "issueIds": ["KAL-12"] }
  }'
```

## Reporting

Return a compact record:

- harness and baseline version
- root cause
- predicted outcome
- candidate and baseline score
- recommendation: promote, revert, or keep iterating

If the score did not beat baseline, say so plainly. A failed candidate is still
useful evidence.
