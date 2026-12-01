import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  createRun,
  finishRun,
  getRun,
  listRuns,
  markInterruptedRuns,
  stats,
} from "./db.mjs";

const HERE = import.meta.dirname;
const REPO_ROOT = path.resolve(HERE, "..", "..");
const PUBLIC_DIR = path.join(HERE, "public");
const SUITES = {
  "e2e-dev": {
    label: "E2E (dev, throwaway instance)",
    config: path.join(REPO_ROOT, "tests/e2e/playwright.config.ts"),
    dir: path.join(REPO_ROOT, "tests/e2e"),
  },
  "release-smoke": {
    label: "Release smoke (live target)",
    config: path.join(REPO_ROOT, "tests/release-smoke/playwright.config.ts"),
    dir: path.join(REPO_ROOT, "tests/release-smoke"),
  },
};
const PORT = Number(process.env.TEST_COCKPIT_PORT ?? 4750);
const HOST = process.env.TEST_COCKPIT_HOST ?? "127.0.0.1";
const TOKEN = process.env.TEST_COCKPIT_TOKEN ?? "";
const running = new Map();

markInterruptedRuns();

function json(res, status, body) {
  res.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) reject(new Error("body too large"));
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function discoverSpecs(suiteId) {
  const suite = SUITES[suiteId];
  if (!suite) return [];
  try {
    return fs
      .readdirSync(suite.dir)
      .filter((name) => name.endsWith(".spec.ts"))
      .sort()
      .map((name) => ({
        id: `${suiteId}:${name}`,
        suite: suiteId,
        file: name,
        label: name.replace(/\.spec\.ts$/, "").replaceAll("-", " "),
      }));
  } catch {
    return [];
  }
}

function allSpecs() {
  return Object.keys(SUITES).flatMap((suiteId) => discoverSpecs(suiteId));
}

function requireAuth(req, res) {
  if (!TOKEN) return true;
  const header = req.headers["x-cockpit-token"];
  const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
  if (header === TOKEN || url.searchParams.get("token") === TOKEN) return true;
  json(res, 401, { error: "Cockpit token required" });
  return false;
}

function startRun({ specId, suiteId }) {
  const spec = allSpecs().find((entry) => entry.id === specId);
  if (!spec) throw new Error(`Unknown spec: ${specId}`);
  const suite = SUITES[spec.suite];
  const id = randomUUID();
  createRun({ id, spec: spec.id, mode: spec.suite });

  const started = Date.now();
  const args = [
    "playwright",
    "test",
    spec.file,
    "--config",
    suite.config,
    "--reporter=json",
  ];
  const child = spawn("npx", args, {
    cwd: REPO_ROOT,
    shell: process.platform === "win32",
    env: {
      ...process.env,
      PAPERCLIP_E2E_SERVER_TIMEOUT: process.env.PAPERCLIP_E2E_SERVER_TIMEOUT ?? "240000",
      PLAYWRIGHT_JSON_OUTPUT_NAME: path.join(REPO_ROOT, "test-results", `${id}.json`),
    },
  });

  running.set(id, { child, started, spec: spec.id });

  let output = "";
  const append = (chunk) => {
    output += chunk.toString();
    if (output.length > 200_000) output = output.slice(-200_000);
  };
  child.stdout.on("data", append);
  child.stderr.on("data", append);
  child.on("close", (code) => {
    running.delete(id);
    const durationMs = Date.now() - started;
    const status = code === 0 ? "passed" : "failed";
    let summary = null;
    try {
      const raw = fs.readFileSync(
        path.join(REPO_ROOT, "test-results", `${id}.json`),
        "utf8",
      );
      const parsed = JSON.parse(raw);
      const counts = parsed.stats ?? {};
      summary = JSON.stringify({
        expected: counts.expected ?? null,
        unexpected: counts.unexpected ?? null,
        skipped: counts.skipped ?? null,
        duration: counts.duration ?? null,
      });
    } catch {
      // JSON reporter output is best-effort evidence.
    }
    finishRun({ id, status, exitCode: code ?? -1, output, summary, durationMs });
  });

  return id;
}

function serveStatic(req, res, pathname) {
  const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const target = path.resolve(PUBLIC_DIR, relative);
  if (!target.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  fs.readFile(target, (error, data) => {
    if (error) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const ext = path.extname(target);
    const type =
      ext === ".js"
        ? "text/javascript"
        : ext === ".css"
          ? "text/css"
          : ext === ".png"
            ? "image/png"
            : "text/html";
    res.writeHead(200, { "content-type": type });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host}`);

  try {
    if (url.pathname === "/api/state") {
      return json(res, 200, {
        suites: Object.entries(SUITES).map(([id, suite]) => ({
          id,
          label: suite.label,
          specs: discoverSpecs(id),
        })),
        running: Array.from(running.keys()),
        stats: stats(),
      });
    }

    if (url.pathname === "/api/history") {
      return json(res, 200, listRuns(Number(url.searchParams.get("limit") ?? 50)));
    }

    if (url.pathname.startsWith("/api/run/")) {
      const id = url.pathname.slice("/api/run/".length);
      const run = getRun(id);
      return run ? json(res, 200, run) : json(res, 404, { error: "Run not found" });
    }

    if (url.pathname === "/api/run" && req.method === "POST") {
      if (!requireAuth(req, res)) return;
      const body = await readBody(req);
      const specId = typeof body.spec === "string" ? body.spec : "";
      const id = startRun({ specId });
      return json(res, 202, { id });
    }

    if (url.pathname === "/api/artifact") {
      const requested = url.searchParams.get("path") ?? "";
      const base = path.join(REPO_ROOT, "test-results");
      const target = path.resolve(base, requested);
      if (!target.startsWith(base) || !fs.existsSync(target)) {
        return json(res, 404, { error: "Artifact not found" });
      }
      res.writeHead(200, { "cache-control": "no-store" });
      return fs.createReadStream(target).pipe(res);
    }

    if (req.method === "GET") {
      return serveStatic(req, res, url.pathname);
    }

    return json(res, 405, { error: "Method not allowed" });
  } catch (error) {
    return json(res, 500, { error: error instanceof Error ? error.message : String(error) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[test-cockpit] http://${HOST}:${PORT}`);
  console.log(`[test-cockpit] repo: ${REPO_ROOT}`);
});
