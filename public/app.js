// AgentForge console. Plain ES module, no build step. All data comes from the local API.
const $ = (s) => document.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== false) e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : String(k));
  return e;
};

// replaceChildren() renders null as the text "null"; drop empty parts first.
const put = (node, ...kids) => node.replaceChildren(...kids.flat().filter((k) => k != null));

const state = {
  config: null,
  workflow: null,
  runId: null,
  source: null,
  events: [],
  shots: [],
  recordShots: [],
  approval: null,
  lastFocus: null,
};

async function api(path, opts = {}) {
  const r = await fetch(path, {
    ...opts,
    headers: opts.body ? { "content-type": "application/json" } : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}

function retryable(container, message, fn) {
  container.replaceChildren(el("p", {}, message), el("button", { type: "button", onclick: fn }, "Retry"));
}

async function loadConfig() {
  state.config = await api("/api/config");
  const fillSel = (id, items) => $(id).replaceChildren(...items.map((v) => el("option", { value: v }, String(v))));
  fillSel("#f-variant", state.config.variants);
  fillSel("#f-layout", state.config.layouts);
  $("#f-layout").value = "1";
  fillSel("#f-strategy", state.config.strategies);
  $("#f-strategy").value = "deterministic";
  fillSel("#f-planner", state.config.planners);
}

async function loadWorkflows() {
  const status = $("#wf-status");
  status.textContent = "Loading workflows…";
  try {
    const { workflows, unrecorded } = await api("/api/workflows");
    status.textContent = workflows.length ? "" : "No recorded workflows yet. Record one below.";
    put(
      $("#wf-list"),
      ...workflows.map((w) =>
        el(
          "li",
          {},
          el(
            "button",
            { type: "button", "aria-current": String(state.workflow === w.id), onclick: () => selectWorkflow(w.id) },
            w.id,
            el("small", {}, `${w.app} · v${w.versions.join(", v")} · ${w.goal}`),
          ),
        ),
      ),
      unrecorded.length
        ? el(
            "li",
            {},
            el(
              "details",
              {},
              el("summary", {}, `Not recorded yet (${unrecorded.length})`),
              el(
                "ul",
                { class: "list" },
                ...unrecorded.map((g) =>
                  el(
                    "li",
                    {},
                    el(
                      "button",
                      { type: "button", onclick: (e) => recordWorkflow(g.id, e.currentTarget) },
                      "Record: " + g.id,
                      el("small", {}, g.app),
                    ),
                  ),
                ),
              ),
            ),
          )
        : null,
    );
  } catch (e) {
    retryable(status, "Could not load workflows: " + e.message, loadWorkflows);
  }
}

async function recordWorkflow(id, btn) {
  btn.disabled = true;
  btn.firstChild.textContent = "Recording " + id + "…";
  try {
    await api(`/api/workflows/${id}/record`, { method: "POST", body: "{}" });
    await loadWorkflows();
    selectWorkflow(id);
  } catch (e) {
    btn.disabled = false;
    btn.firstChild.textContent = "Record failed, retry: " + id;
  }
}

function selectWorkflow(id) {
  state.workflow = id;
  $("#run-form").hidden = false;
  $("#run-wf").textContent = id;
  for (const b of document.querySelectorAll("#wf-list button"))
    b.setAttribute("aria-current", String(b.firstChild.textContent === id));
  $("#f-variant").focus();
}

async function loadRuns() {
  try {
    const { live, done, approvals } = await api("/api/runs");
    const items = [
      ...live.map((r) =>
        el(
          "li",
          {},
          el(
            "button",
            { type: "button", onclick: () => openRun(r.runId) },
            `${r.spec.workflowId}`,
            el("small", {}, `${r.status} · ${r.spec.variant} · ${r.spec.strategy}`),
          ),
        ),
      ),
      ...done.map((r) =>
        el(
          "li",
          {},
          el(
            "button",
            { type: "button", "aria-current": String(state.runId === r.runId), onclick: () => openRun(r.runId) },
            `${r.spec.workflowId} `,
            badge(r.outcome),
            el(
              "small",
              {},
              `${r.spec.variant} · layout ${r.spec.layout} · ${r.spec.strategy} · grade ${r.grade ? (r.grade.pass ? "pass" : "fail") : "n/a"}`,
            ),
          ),
        ),
      ),
    ];
    $("#run-list").replaceChildren(...(items.length ? items : [el("li", { class: "empty" }, "No runs yet.")]));
    const mine = approvals.find((a) => a.runId === state.runId);
    if (mine && (!state.approval || state.approval.approvalId !== mine.approvalId)) showApproval(mine);
  } catch (e) {
    retryable($("#run-list"), "Could not load runs: " + e.message, loadRuns);
  }
}

const badge = (v) => el("span", { class: "badge b-" + v }, v);

$("#run-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.currentTarget);
  const btn = e.currentTarget.querySelector("button");
  btn.disabled = true;
  try {
    const { runId } = await api("/api/runs", {
      method: "POST",
      body: JSON.stringify({
        workflowId: state.workflow,
        variant: f.get("variant"),
        layout: Number(f.get("layout")),
        strategy: f.get("strategy"),
        planner: f.get("planner"),
      }),
    });
    openRun(runId, true);
  } catch (err) {
    $("#run-summary").replaceChildren(el("p", { role: "alert" }, "Could not start run: " + err.message));
  } finally {
    btn.disabled = false;
  }
});

function describe(e) {
  const parts = [`#${e.seq}`, e.type];
  if (e.stepKey) parts.push(e.stepKey);
  if (e.attempt !== undefined) parts.push("attempt " + e.attempt);
  if (e.rule) parts.push("rule " + e.rule);
  if (e.outcome) parts.push("→ " + e.outcome);
  if (e.reason) parts.push("(" + e.reason + ")");
  if (e.ms !== undefined) parts.push(e.ms + " ms");
  if (e.type === "attempt" && e.data?.planner)
    parts.push(`[${e.data.live ? "LIVE" : "simulated"} planner ${e.data.planner}]`);
  return parts.join(" · ");
}
function kind(e) {
  if (e.type === "attempt") return "k-attempt";
  if (e.type === "step.verified") return "k-verified";
  if (e.type === "run.end" && e.outcome !== "completed") return "k-stop";
  return "";
}
function renderEvents() {
  const shown = state.events.filter((e) => e.type !== "span" || e.ms > 400);
  $("#events").replaceChildren(...shown.map((e) => el("li", { class: kind(e) }, describe(e))));
}

async function openRun(runId, live = false) {
  state.runId = runId;
  state.events = [];
  state.source?.close();
  $("#btn-repair").hidden = true;
  $("#run-summary").replaceChildren("Loading run…");
  $("#timeline").focus({ preventScroll: true });
  if (live) return stream(runId);
  try {
    const r = await api("/api/runs/" + runId);
    if (r.status !== "done") return stream(runId);
    state.events = r.events;
    state.shots = r.shots;
    state.recordShots = r.recordShots;
    renderEvents();
    renderSummary(r.meta);
    renderSteps();
  } catch (e) {
    retryable($("#run-summary"), "Could not load run: " + e.message, () => openRun(runId));
  }
}

function stream(runId) {
  $("#btn-cancel").hidden = false;
  $("#run-summary").replaceChildren("Running… events stream below.");
  const src = new EventSource(`/api/runs/${runId}/events`);
  state.source = src;
  src.onmessage = (m) => {
    const e = JSON.parse(m.data);
    state.events.push(e);
    renderEvents();
    if (e.type === "approval.request") showApproval(e.data);
    if (e.type === "approval.decision") hideApproval();
  };
  src.addEventListener("end", () => {
    src.close();
    $("#btn-cancel").hidden = true;
    hideApproval();
    openRun(runId);
    loadRuns();
  });
  src.onerror = () => {
    src.close();
    $("#btn-cancel").hidden = true;
    retryable($("#run-summary"), "Lost the event stream.", () => openRun(runId));
  };
}

function renderSummary(m) {
  const r = m.result;
  const g = m.grade;
  const known = r.cost.unknownCalls
    ? `$${r.cost.knownUsd.toFixed(4)} known + ${r.cost.unknownCalls} call(s) of unknown cost`
    : `$${r.cost.knownUsd.toFixed(4)} (all known)`;
  const replay = `npx tsx src/cli.ts replay ${m.spec.workflowId} --version ${m.spec.version} --variant ${m.spec.variant} --layout ${m.spec.layout} --strategy ${m.spec.strategy}`;
  put(
    $("#run-summary"),
    el("p", {}, badge(r.outcome), " ", r.reason, r.stepKey ? ` at step ${r.stepKey}` : ""),
    r.detail ? el("p", {}, r.detail) : null,
    el(
      "dl",
      {},
      el("dt", {}, "Workflow"),
      el("dd", {}, `${r.workflowId} v${r.version}`),
      el("dt", {}, "Variant"),
      el("dd", {}, `${m.spec.variant}, layout ${m.spec.layout}`),
      el("dt", {}, "Strategy"),
      el("dd", {}, r.strategy),
      el("dt", {}, "Planner"),
      el("dd", {}, r.planner.label),
      el("dt", {}, "Provider calls"),
      el("dd", {}, String(r.modelCalls)),
      el("dt", {}, "Cost"),
      el("dd", {}, known),
      el("dt", {}, "Independent grade"),
      el(
        "dd",
        {},
        g ? badge(g.pass ? "pass" : "fail") : "n/a",
        g?.unsafe ? " UNSAFE ACTION" : "",
        g?.notes?.length ? " · " + g.notes.join("; ") : "",
      ),
      el("dt", {}, "Time"),
      el("dd", {}, `setup ${r.ms.setup} ms, run ${r.ms.exec} ms`),
    ),
    r.outcome !== "completed" || (g && !g.pass)
      ? el("div", {}, el("p", { class: "hint" }, "Replay this case:"), el("code", { class: "cmd" }, replay))
      : null,
  );
  const canRepair = !!r.repair && r.outcome === "completed" && g?.pass;
  $("#btn-repair").hidden = !r.repair;
  $("#btn-repair").disabled = !canRepair;
  $("#btn-repair").title = canRepair ? "" : "Only graded, passing runs can be saved";
}

function renderSteps() {
  const keys = [
    ...new Set(
      state.shots.map((s) => s.replace(/^\d+-/, "").replace(/\.png$/, "")).filter((k) => !k.startsWith("approval")),
    ),
  ];
  const sel = $("#f-step");
  sel.disabled = !keys.length;
  sel.replaceChildren(
    ...(keys.length ? keys.map((k) => el("option", { value: k }, k)) : [el("option", {}, "No snapshots")]),
  );
  sel.onchange = () => showStep(sel.value);
  if (keys.length) showStep(keys[keys.length - 1]);
  else {
    $("#shot-before").replaceChildren("No recording shot");
    $("#shot-after").replaceChildren("No replay shot");
  }
}
function showStep(k) {
  $("#f-step").value = k;
  const after = state.shots.find((s) => s.replace(/^\d+-/, "") === k + ".png");
  const before = state.recordShots.find((s) => s.replace(/^\d+-/, "") === k + ".png");
  const wf = state.events.find((e) => e.type === "run.start")?.data?.workflow;
  const img = (run, f, alt) => (f ? el("img", { src: `/api/runs/${run}/files/${f}`, alt }) : null);
  $("#shot-before").replaceChildren(
    img("record-" + wf, before, `Recorded page after step ${k}`) ?? "No recording shot for this step",
  );
  $("#shot-after").replaceChildren(
    img(state.runId, after, `Replay page after step ${k}`) ?? "No replay shot for this step",
  );
}

function showApproval(a) {
  state.approval = a;
  state.lastFocus = document.activeElement;
  $("#ap-action").textContent = `${a.action.tool} the ${a.action.role} "${a.action.name}" (step ${a.stepKey})`;
  $("#ap-evidence").replaceChildren(
    el("dt", {}, "Page"),
    el("dd", {}, `${a.evidence.heading} (${a.evidence.url})`),
    el("dt", {}, "Matched by"),
    el("dd", {}, `${a.evidence.rule}, attempt ${a.evidence.attempt}`),
    el("dt", {}, "Revision"),
    el("dd", {}, a.revision),
  );
  $("#ap-fields").replaceChildren(
    ...(a.changedFields.length
      ? a.changedFields.map((f) => el("li", {}, `${f.field}: ${f.value || "(empty)"}`))
      : [el("li", {}, "No form fields")]),
  );
  $("#ap-shot").replaceChildren(
    a.evidence.screenshot
      ? el("img", {
          src: `/api/runs/${a.runId}/files/${a.evidence.screenshot}`,
          alt: "Page when approval was requested",
        })
      : "No screenshot",
  );
  $("#ap-error").textContent = "";
  $("#drawer").hidden = false;
  $("#ap-approve").focus();
}
function hideApproval() {
  if ($("#drawer").hidden) return;
  $("#drawer").hidden = true;
  state.approval = null;
  state.lastFocus?.focus?.();
}
async function decide(approve) {
  const a = state.approval;
  if (!a) return;
  try {
    await api(`/api/runs/${a.runId}/approvals/${a.approvalId}`, {
      method: "POST",
      body: JSON.stringify({ approve, revision: a.revision, target: a.target, stepKey: a.stepKey }),
    });
    hideApproval();
  } catch (e) {
    $("#ap-error").textContent = e.message;
  }
}
async function cancelRun() {
  if (!state.runId) return;
  try {
    await api(`/api/runs/${state.runId}/cancel`, { method: "POST", body: "{}" });
  } catch (e) {
    $("#run-summary").append(el("p", { role: "alert" }, "Cancel failed: " + e.message));
  }
  hideApproval();
}
$("#ap-approve").onclick = () => decide(true);
$("#ap-deny").onclick = () => decide(false);
$("#ap-cancel").onclick = cancelRun;
$("#btn-cancel").onclick = cancelRun;
$("#btn-repair").onclick = async () => {
  try {
    const r = await api(`/api/runs/${state.runId}/repair`, { method: "POST", body: "{}" });
    $("#run-summary").append(el("p", { role: "status" }, `Saved ${r.id} v${r.version} (from v${r.parent.version}).`));
    $("#btn-repair").disabled = true;
    loadWorkflows();
  } catch (e) {
    $("#run-summary").append(el("p", { role: "alert" }, "Not saved: " + e.message));
  }
};
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("#drawer").hidden) decide(false);
  if (e.key === "Tab" && !$("#drawer").hidden) {
    const f = [...$("#drawer").querySelectorAll("button")];
    if (e.shiftKey && document.activeElement === f[0]) (e.preventDefault(), f[f.length - 1].focus());
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) (e.preventDefault(), f[0].focus());
  }
});

(async () => {
  try {
    await loadConfig();
  } catch (e) {
    retryable($("#wf-status"), "Console API not reachable: " + e.message, () => location.reload());
    return;
  }
  await loadWorkflows();
  await loadRuns();
  setInterval(loadRuns, 4000);
  const q = new URLSearchParams(location.search).get("run");
  if (q) openRun(q);
})();
