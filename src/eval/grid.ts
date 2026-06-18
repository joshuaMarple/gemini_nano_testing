// ─────────────────────────────────────────────────────────────────────────
// THE EVAL GRID  (the centerpiece)
//
// You cannot unit-test a language model's judgment: it's non-deterministic
// and the point is that it generalizes beyond what you hard-coded. So we
// MEASURE instead of assert. Pick a scenario, run every prompt variant ×
// every labeled case, and read off a pass rate with each failure expanded
// for debugging. Treat the score like a regression suite for your PROMPT.
//
// Cells run SEQUENTIALLY (one Nano call at a time) — on-device Nano runs on
// a single accelerator, so concurrency bought little but made the display
// noisier. Run each case N times to surface non-determinism: a cell that is
// neither all-pass nor all-fail is flaky (amber). Results are kept per
// scenario so you can switch back and review, and can be exported to CSV.
// ─────────────────────────────────────────────────────────────────────────

import { getLM, type LM } from "../lm";
import { runCase, variantsFor, type Scenario } from "../scenario";
import { SCENARIOS } from "../scenarios";

const MAX_RUNS = 10;

// ── Model selection ──────────────────────────────────────────────────────
type ModelChoice = { make: (s: Scenario) => LM; label: string; real: boolean };

/** Deterministic stand-in shaped like the real LM, driven by each
 *  scenario's own `stub`. Demo-only — meant to fail the [hard] rows. */
function makeStubLM(s: Scenario): LM {
  return {
    availability: async () => "available",
    create: async () => ({
      prompt: async (input: string) =>
        JSON.stringify(s.stub(input, { name: "", fixture: "", expected: "" })),
      destroy() {},
    }),
  };
}

async function selectModel(): Promise<ModelChoice> {
  const real = getLM();
  if (real) {
    try {
      if ((await real.availability()) === "available") {
        return { make: () => real, label: "on-device Gemini Nano", real: true };
      }
    } catch {
      /* fall through */
    }
  }
  return { make: makeStubLM, label: "naive stub (no Nano)", real: false };
}

// ── State ──────────────────────────────────────────────────────────────
type RunResult = {
  got?: string;
  pass: boolean;
  reasoning?: string;
  evidence?: string;
  raw?: string;
  error?: string;
};
type CellData = { state: "queued" | "running" | "done"; runs: RunResult[] };

// One CSV row per individual attempt.
type AttemptRecord = {
  scenario: string;
  case: string;
  expected: string;
  variant: string;
  run: number;
  got: string;
  pass: boolean;
  reasoning: string;
  evidence: string;
};

const ALL = "__all__"; // dropdown value that runs every scenario in sequence

let scenario: Scenario = SCENARIOS[0]; // the scenario currently on screen
let allMode = false; // true when the "All scenarios" option is selected
const stateByScenario = new Map<string, CellData[][]>(); // id → [case][variant]
let records: AttemptRecord[] = [];
let aborted = false;
let busy = false;
let model: ModelChoice | null = null;

function ensureState(s: Scenario): CellData[][] {
  let st = stateByScenario.get(s.id);
  const variants = variantsFor(s);
  if (!st) {
    st = s.cases.map(() => variants.map(() => ({ state: "queued" as const, runs: [] })));
    stateByScenario.set(s.id, st);
  }
  return st;
}

// ── DOM helpers ──────────────────────────────────────────────────────────
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const apiStatus = $<HTMLSpanElement>("apiStatus");
const summaryEl = $<HTMLDivElement>("summary");
const runAllBtn = $<HTMLButtonElement>("runAll");
const stopBtn = $<HTMLButtonElement>("stopBtn");
const downloadBtn = $<HTMLButtonElement>("downloadCsv");
const boardEl = $<HTMLDivElement>("board");
const scenarioSel = $<HTMLSelectElement>("scenario");
const runsSel = $<HTMLSelectElement>("runs");

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Reduce a cell's runs to a {kind,label} for display.
function cellInfo(c: CellData): { kind: string; label: string } {
  if (c.state === "queued") return { kind: "queued", label: "queued" };
  const total = c.runs.length;
  const passes = c.runs.filter((r) => r.pass).length;
  const errors = c.runs.filter((r) => r.error).length;
  if (c.state === "running") return { kind: "running", label: total ? `${passes}/${total}…` : "running…" };
  // done
  if (errors === total && total > 0) return { kind: "error", label: "ERROR" };
  if (passes === total) return { kind: "pass", label: total > 1 ? `${passes}/${total}` : "PASS" };
  if (passes === 0) return { kind: "fail", label: total > 1 ? `0/${total}` : "FAIL" };
  return { kind: "flaky", label: `${passes}/${total}` }; // mixed → flaky
}

const PILL: Record<string, string> = {
  pass: "ok", fail: "bad", error: "bad", flaky: "warn", running: "warn", queued: "unknown",
};

// ── Board: one <section.panel> per scenario, stacked. In single-scenario
// mode the board holds one panel; in "All scenarios" mode it holds them all,
// so nothing flips out of view during a run.
function scenariosOnBoard(): Scenario[] {
  return allMode ? SCENARIOS : [scenario];
}
function panelOf(s: Scenario): HTMLElement {
  return boardEl.querySelector(`section.panel[data-sid="${s.id}"]`) as HTMLElement;
}
function gridOf(s: Scenario): HTMLTableElement {
  return panelOf(s).querySelector("table.grid") as HTMLTableElement;
}
function failuresOf(s: Scenario): HTMLElement {
  return panelOf(s).querySelector("section.failures") as HTMLElement;
}
function cellEl(s: Scenario, ci: number, vi: number): HTMLTableCellElement {
  return gridOf(s).querySelector(`td.cell[data-case="${ci}"][data-variant="${vi}"]`) as HTMLTableCellElement;
}

function renderBoard() {
  const list = scenariosOnBoard();
  boardEl.innerHTML = list
    .map(
      (s) => `
      <section class="panel" data-sid="${s.id}">
        <h2 class="panel-title">${escapeHtml(s.name)} <span class="panel-score muted" data-panel-score>—</span></h2>
        <p class="muted blurb">${escapeHtml(s.blurb)}</p>
        <table class="grid"></table>
        <section class="failures"></section>
      </section>`,
    )
    .join("");
  for (const s of list) renderGrid(s);
}

function renderGrid(s: Scenario) {
  const variants = variantsFor(s);
  ensureState(s);
  const head = `<thead><tr><th>Case</th>${variants
    .map((v, vi) => `<th><div class="variant-name">${escapeHtml(v.name)}</div><div class="variant-score" data-variant-score="${vi}">—</div></th>`)
    .join("")}</tr></thead>`;
  const body = s.cases
    .map(
      (t, ci) =>
        `<tr><td class="test-name">${escapeHtml(t.name)} <span class="exp">→ ${escapeHtml(t.expected)}</span></td>${variants
          .map((_, vi) => `<td class="cell" data-case="${ci}" data-variant="${vi}"></td>`)
          .join("")}</tr>`,
    )
    .join("");
  gridOf(s).innerHTML = head + `<tbody>${body}</tbody>`;
  for (let ci = 0; ci < s.cases.length; ci++)
    for (let vi = 0; vi < variants.length; vi++) updateCell(s, ci, vi);
  updateScores(s);
  renderFailures(s);
}

function updateCell(s: Scenario, ci: number, vi: number) {
  const c = ensureState(s)[ci][vi];
  const { kind, label } = cellInfo(c);
  const el = cellEl(s, ci, vi);
  el.innerHTML = `<span class="pill pill-${PILL[kind]}">${label}</span>`;
  el.className = `cell cell-${kind}`;
}

function updateScores(s: Scenario) {
  const variants = variantsFor(s);
  const st = ensureState(s);
  let totalPass = 0, totalAttempts = 0;
  for (let vi = 0; vi < variants.length; vi++) {
    let casesPass = 0, casesDone = 0, attemptPass = 0, attemptTotal = 0;
    for (let ci = 0; ci < s.cases.length; ci++) {
      const c = st[ci][vi];
      if (c.state !== "done") continue;
      casesDone++;
      const passes = c.runs.filter((r) => r.pass).length;
      if (passes === c.runs.length) casesPass++;
      attemptPass += passes;
      attemptTotal += c.runs.length;
    }
    totalPass += attemptPass;
    totalAttempts += attemptTotal;
    const el = gridOf(s).querySelector(`[data-variant-score="${vi}"]`) as HTMLDivElement;
    const left = s.cases.length - casesDone;
    const runsPart = attemptTotal > s.cases.length ? ` · ${attemptPass}/${attemptTotal} runs` : "";
    el.textContent = `${casesPass}/${casesDone || 0} cases${runsPart}${left ? ` · ${left} left` : ""}`;
  }
  const ps = panelOf(s).querySelector("[data-panel-score]") as HTMLSpanElement;
  ps.textContent = totalAttempts ? `${totalPass}/${totalAttempts} runs passed` : "—";
}

function renderFailures(s: Scenario) {
  const variants = variantsFor(s);
  const items: string[] = [];
  const st = ensureState(s);
  for (let ci = 0; ci < s.cases.length; ci++) {
    for (let vi = 0; vi < variants.length; vi++) {
      const c = st[ci][vi];
      if (c.state !== "done") continue;
      const passes = c.runs.filter((r) => r.pass).length;
      if (passes === c.runs.length) continue; // all good
      const t = s.cases[ci];
      const { kind, label } = cellInfo(c);
      // Show one representative failing run (and note the split if flaky).
      const bad = c.runs.find((r) => !r.pass) ?? c.runs[0];
      const split = c.runs.length > 1 ? ` <span class="variant-tag">${label}${kind === "flaky" ? " flaky" : ""}</span>` : "";
      items.push(`
        <article class="failure">
          <header>
            <span class="pill pill-${kind === "flaky" ? "warn" : "bad"}">${kind === "flaky" ? "FLAKY" : kind === "error" ? "ERROR" : "FAIL"}</span>
            <strong>${escapeHtml(t.name)}</strong>
            <span class="variant-tag">[${escapeHtml(variants[vi].name)}]</span>${split}
          </header>
          ${
            bad.error
              ? `<pre class="err">${escapeHtml(bad.error)}</pre>`
              : `<p><strong>got:</strong> ${escapeHtml(bad.got ?? "")} · <strong>expected:</strong> ${escapeHtml(t.expected)}</p>
                 <p><strong>reasoning:</strong> ${escapeHtml(bad.reasoning ?? "")}</p>
                 <p><strong>evidence:</strong> ${escapeHtml(bad.evidence ?? "")}</p>
                 <details><summary>raw</summary><pre>${escapeHtml(bad.raw ?? "")}</pre></details>`
          }
        </article>`);
    }
  }
  failuresOf(s).innerHTML = items.length
    ? `<h3>Failures &amp; flakes (${items.length})</h3>` + items.join("")
    : `<p class="muted">No failures.</p>`;
}

// Cache fixture fetches.
const fixtureCache = new Map<string, Promise<string>>();
function loadFixture(fixture: string): Promise<string> {
  let p = fixtureCache.get(fixture);
  if (!p) {
    // BASE_URL is "/" in dev and "./" in the build, so this resolves both
    // locally and under a GitHub Pages project subpath.
    p = fetch(`${import.meta.env.BASE_URL}fixtures/${fixture}`).then((res) => {
      if (!res.ok) throw new Error(`Failed to load ${fixture}: ${res.status}`);
      return res.text();
    });
    fixtureCache.set(fixture, p);
  }
  return p;
}

// ── The run ──────────────────────────────────────────────────────────────
function currentRuns(): number {
  return Number(runsSel.value) || 1;
}

/** Run one scenario sequentially, updating its panel in place. Its panel
 *  must already be on the board (renderBoard puts it there). Appends to
 *  `records`. */
async function runScenario(s: Scenario, runs: number, lm: LM) {
  const variants = variantsFor(s);
  const st = ensureState(s);
  for (let ci = 0; ci < s.cases.length; ci++)
    for (let vi = 0; vi < variants.length; vi++) st[ci][vi] = { state: "queued", runs: [] };
  renderGrid(s);

  for (let ci = 0; ci < s.cases.length; ci++) {
    const t = s.cases[ci];
    let text: string | null = null;
    let loadErr: string | null = null;
    try {
      text = await loadFixture(t.fixture);
    } catch (e) {
      loadErr = e instanceof Error ? e.message : String(e);
    }

    for (let vi = 0; vi < variants.length; vi++) {
      if (aborted) return;
      st[ci][vi] = { state: "running", runs: [] };
      updateCell(s, ci, vi);

      for (let r = 1; r <= runs; r++) {
        if (aborted) return;
        let rr: RunResult;
        try {
          if (loadErr || text === null) throw new Error(loadErr ?? "no fixture");
          const res = await runCase(s, text, t, variants[vi].systemPrompt, lm);
          if (!res) throw new Error("runCase returned null (model unavailable or unparseable)");
          rr = {
            got: res.label,
            pass: res.label === t.expected,
            reasoning: res.reasoning,
            evidence: res.evidence,
            raw: res.raw,
          };
        } catch (e) {
          rr = { pass: false, error: e instanceof Error ? e.stack || e.message : String(e) };
        }
        st[ci][vi].runs.push(rr);
        records.push({
          scenario: s.name,
          case: t.name,
          expected: t.expected,
          variant: variants[vi].name,
          run: r,
          got: rr.got ?? (rr.error ? "ERROR" : ""),
          pass: rr.pass,
          reasoning: rr.reasoning ?? rr.error ?? "",
          evidence: rr.evidence ?? "",
        });
        updateCell(s, ci, vi);
        updateScores(s);
      }
      st[ci][vi].state = "done";
      updateCell(s, ci, vi);
      updateScores(s);
      renderFailures(s);
    }
  }
}

function setBusy(on: boolean) {
  busy = on;
  runAllBtn.disabled = on;
  scenarioSel.disabled = on;
  runsSel.disabled = on;
  stopBtn.disabled = !on;
  downloadBtn.disabled = on || records.length === 0;
}

// "Run grid" — runs the selected scenario, or every scenario when the
// "All scenarios" option is chosen.
async function runGrid() {
  if (busy || !model) return;
  records = [];
  aborted = false;
  setBusy(true);
  const runs = currentRuns();

  renderBoard(); // all panels already on screen; we just fill them in place
  if (allMode) {
    for (const s of SCENARIOS) {
      if (aborted) break;
      summaryEl.textContent = `running ${s.name}…`;
      await runScenario(s, runs, model.make(s));
    }
    summaryEl.textContent = (aborted ? "aborted — " : "all scenarios done — ") + overallLine(runs);
  } else {
    summaryEl.textContent = "running…";
    await runScenario(scenario, runs, model.make(scenario));
    summaryEl.textContent = (aborted ? "aborted — " : "") + summaryLine(scenario, runs);
  }
  setBusy(false);
}

function summaryLine(s: Scenario, runs: number): string {
  const variants = variantsFor(s);
  const st = ensureState(s);
  return variants
    .map((v, vi) => {
      let cp = 0, ap = 0, at = 0;
      for (let ci = 0; ci < s.cases.length; ci++) {
        const c = st[ci][vi];
        const p = c.runs.filter((r) => r.pass).length;
        if (p === c.runs.length && c.runs.length) cp++;
        ap += p;
        at += c.runs.length;
      }
      return `${v.name}: ${cp}/${s.cases.length} cases${runs > 1 ? `, ${ap}/${at} runs` : ""}`;
    })
    .join(" · ");
}

function overallLine(runs: number): string {
  let ap = 0, at = 0;
  for (const r of records) {
    at++;
    if (r.pass) ap++;
  }
  return `${ap}/${at} runs passed across ${SCENARIOS.length} scenarios${runs > 1 ? ` (${runs}×/case)` : ""}`;
}

// ── CSV export ─────────────────────────────────────────────────────────
function toCsv(rows: AttemptRecord[]): string {
  const cell = (v: unknown) => `"${String(v).replace(/\r?\n/g, " ").replace(/"/g, '""')}"`;
  const header = ["scenario", "case", "expected", "variant", "run", "got", "pass", "reasoning", "evidence"];
  const lines = [header.join(",")];
  for (const r of rows)
    lines.push([r.scenario, r.case, r.expected, r.variant, r.run, r.got, r.pass, r.reasoning, r.evidence].map(cell).join(","));
  return lines.join("\n");
}

function downloadCsv() {
  if (!records.length) return;
  const blob = new Blob([toCsv(records)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "eval-results.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ── Scenario switching ─────────────────────────────────────────────────
function onSelectChange() {
  if (busy) return;
  summaryEl.textContent = "—";
  if (scenarioSel.value === ALL) {
    allMode = true; // board shows one panel per scenario, all at once
  } else {
    allMode = false;
    scenario = SCENARIOS.find((s) => s.id === scenarioSel.value) ?? SCENARIOS[0];
  }
  renderBoard();
}

runAllBtn.addEventListener("click", () => void runGrid());
stopBtn.addEventListener("click", () => { aborted = true; });
downloadBtn.addEventListener("click", downloadCsv);
scenarioSel.addEventListener("change", onSelectChange);

(function init() {
  scenarioSel.innerHTML =
    SCENARIOS.map((s) => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join("") +
    `<option value="${ALL}">All scenarios</option>`;
  runsSel.innerHTML = Array.from({ length: MAX_RUNS }, (_, i) => i + 1)
    .map((n) => `<option value="${n}">${n}</option>`)
    .join("");
  renderBoard();
  void (async () => {
    model = await selectModel();
    apiStatus.textContent = model.label;
    apiStatus.className = `pill ${model.real ? "pill-ok" : "pill-warn"}`;
  })();
})();
