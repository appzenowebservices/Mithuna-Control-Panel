import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const dataDir = path.resolve(import.meta.dirname, "data");
fs.mkdirSync(dataDir, { recursive: true });

const db = new DatabaseSync(path.join(dataDir, "test-cockpit.db"));
db.exec(`
  CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY,
    spec TEXT NOT NULL,
    mode TEXT NOT NULL,
    status TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    duration_ms INTEGER,
    exit_code INTEGER,
    output TEXT,
    summary TEXT
  );
`);

export function createRun({ id, spec, mode }) {
  db.prepare(
    `INSERT INTO runs (id, spec, mode, status, started_at) VALUES (?, ?, ?, 'running', ?)`,
  ).run(id, spec, mode, new Date().toISOString());
}

export function finishRun({ id, status, exitCode, output, summary, durationMs }) {
  db.prepare(
    `UPDATE runs SET status = ?, finished_at = ?, exit_code = ?, output = ?, summary = ?, duration_ms = ? WHERE id = ?`,
  ).run(
    status,
    new Date().toISOString(),
    exitCode,
    output ?? null,
    summary ?? null,
    durationMs ?? null,
    id,
  );
}

export function listRuns(limit = 50) {
  return db
    .prepare(`SELECT * FROM runs ORDER BY started_at DESC LIMIT ?`)
    .all(Math.max(1, Math.min(200, Number(limit) || 50)));
}

export function getRun(id) {
  return db.prepare(`SELECT * FROM runs WHERE id = ?`).get(id) ?? null;
}

export function stats() {
  return db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN status = 'passed' THEN 1 ELSE 0 END) AS passed,
         SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
         SUM(CASE WHEN status = 'running' THEN 1 ELSE 0 END) AS running
       FROM runs`,
    )
    .get();
}

export function markInterruptedRuns() {
  db.prepare(
    `UPDATE runs SET status = 'interrupted', finished_at = ? WHERE status = 'running'`,
  ).run(new Date().toISOString());
}
