const state = {
  running: new Set(),
  expanded: new Set(),
};

const $ = (selector) => document.querySelector(selector);

function badge(status) {
  const span = document.createElement("span");
  span.className = `badge ${status}`;
  span.textContent = status;
  return span;
}

function formatDate(value) {
  if (!value) return "";
  return new Date(value).toLocaleString();
}

function formatDuration(ms) {
  if (ms == null) return "";
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

async function fetchState() {
  const response = await fetch("/api/state", { cache: "no-store" });
  if (!response.ok) throw new Error(`state ${response.status}`);
  return response.json();
}

async function fetchHistory() {
  const response = await fetch("/api/history?limit=75", { cache: "no-store" });
  if (!response.ok) throw new Error(`history ${response.status}`);
  return response.json();
}

function renderStats(stats) {
  const total = Number(stats?.total ?? 0);
  const passed = Number(stats?.passed ?? 0);
  const failed = Number(stats?.failed ?? 0);
  const runningCount = Number(stats?.running ?? 0);
  $("#stats").innerHTML = "";
  for (const [label, value] of [
    ["total", total],
    ["passed", passed],
    ["failed", failed],
    ["running", runningCount],
  ]) {
    const box = document.createElement("div");
    box.className = "stat";
    const strong = document.createElement("b");
    strong.textContent = String(value);
    const caption = document.createElement("span");
    caption.textContent = label;
    box.append(strong, caption);
    $("#stats").append(box);
  }
}

function renderSuites(suites, running) {
  const container = $("#suites");
  container.innerHTML = "";
  const template = $("#spec-template");
  for (const suite of suites) {
    const card = document.createElement("div");
    card.className = "suite";
    const title = document.createElement("h3");
    title.textContent = suite.label;
    card.append(title);

    if (!suite.specs.length) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "No specs discovered in this suite.";
      card.append(empty);
    }

    for (const spec of suite.specs) {
      const node = template.content.firstElementChild.cloneNode(true);
      node.querySelector(".spec-label").textContent = spec.label;
      node.querySelector(".spec-file").textContent = spec.file;
      const isRunning = running.includes(spec.id);
      if (isRunning) {
        node.disabled = true;
        node.querySelector(".spec-run").textContent = "Running…";
      }
      node.addEventListener("click", () => runSpec(spec.id, node));
      card.append(node);
    }

    container.append(card);
  }
}

function renderHistory(runs) {
  const container = $("#history");
  container.innerHTML = "";
  if (!runs.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "No runs yet. Pick a spec above.";
    container.append(empty);
    return;
  }
  for (const run of runs) {
    const details = document.createElement("details");
    details.className = "run";
    if (state.expanded.has(run.id)) details.open = true;
    details.addEventListener("toggle", () => {
      if (details.open) state.expanded.add(run.id);
      else state.expanded.delete(run.id);
    });

    const summary = document.createElement("summary");
    summary.append(badge(run.status));
    const name = document.createElement("span");
    name.className = "run-spec";
    name.textContent = run.spec;
    const meta = document.createElement("span");
    meta.className = "run-meta";
    meta.textContent = [formatDate(run.started_at), formatDuration(run.duration_ms)]
      .filter(Boolean)
      .join(" · ");
    summary.append(name, meta);
    details.append(summary);

    if (run.summary) {
      const summaryPre = document.createElement("pre");
      summaryPre.textContent = run.summary;
      details.append(summaryPre);
    }
    if (run.output) {
      const pre = document.createElement("pre");
      pre.textContent = run.output;
      details.append(pre);
    }
    container.append(details);
  }
}

async function refresh() {
  try {
    const [stateBody, history] = await Promise.all([fetchState(), fetchHistory()]);
    state.running = new Set(stateBody.running ?? []);
    renderStats(stateBody.stats);
    renderSuites(stateBody.suites ?? [], stateBody.running ?? []);
    renderHistory(history ?? []);
  } catch (error) {
    console.error(error);
  }
}

async function runSpec(specId, node) {
  node.disabled = true;
  node.querySelector(".spec-run").textContent = "Queuing…";
  try {
    const response = await fetch("/api/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ spec: specId }),
    });
    if (!response.ok) throw new Error(`run ${response.status}`);
    node.querySelector(".spec-run").textContent = "Running…";
    state.running.add(specId);
    setTimeout(refresh, 1200);
  } catch (error) {
    node.disabled = false;
    node.querySelector(".spec-run").textContent = "Run";
    alert(`Could not start run: ${error.message}`);
  }
}

$("#refresh").addEventListener("click", refresh);
refresh();
setInterval(refresh, 5000);
