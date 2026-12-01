import { STAGES, type Project, type Stage, type Srs, type Req } from "../src/domain/types.js";

interface TRow { id: string; title: string; client: string; date: string; durationMin: number; participants: number; speaker: string; org: string; quote: string; match: number; }
interface Sample { project: { name: string; brief: string; role: string; industry: string }; inputs: unknown[]; answers: Record<string, string>; }

let project: Project | null = null;
let transcripts: TRow[] = [];
let sample: Sample;
let tFilter: "all" | "week" | "month" = "all";
let tQuery = "";
let error = "";
let draftingNow = false;

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const pct = (n: number) => `${Math.round(n * 100)}%`;

async function api<T = Project>(path: string, method = "GET", data?: unknown): Promise<T> {
  const res = await fetch(`/api/${path}`, { method, headers: { "content-type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data) });
  const out = await res.json();
  if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
  return out as T;
}
function toast(msg: string) { const t = $("toast"); t.textContent = msg; t.classList.add("show"); setTimeout(() => t.classList.remove("show"), 2200); }
async function act<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try { error = ""; return await fn(); } catch (e) {
    error = (e as Error).message;
    // render() rebuilds the view; keep whatever the person typed so a failed request never wipes their input.
    const typed = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("#view input[id], #view textarea[id]")].filter((x) => x.type !== "file").map((x) => [x.id, x.value] as const);
    render();
    for (const [id, value] of typed) { const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null; if (el && el.value !== value) { el.value = value; el.dispatchEvent(new Event("input")); } }
    return undefined;
  }
}

// ------------------------------------------------------------------ chrome

const LABELS: Record<Stage, string> = { project: "Project", inputs: "Inputs", clarify: "Clarify", calls: "Calls", template: "Template", pipeline: "Pipeline", draft: "SRS Draft", review: "Review & Lock" };
const PILLS: Record<Stage, string> = { project: "Idle", inputs: "Ingesting inputs", clarify: "Clarifying with BA", calls: "Call history", template: "Choosing template", pipeline: "AI pipeline running", draft: "Reviewing SRS", review: "Client review" };

function chrome() {
  const cur = project ? STAGES.indexOf(project.stage) : 0;
  $("stepper").innerHTML = STAGES.map((s, i) => {
    const state = i < cur ? "done" : i === cur ? "now" : "";
    return `${i ? `<span class="bar ${i <= cur ? "done" : ""}"></span>` : ""}<button class="step ${state}" data-act="goto" data-stage="${s}" ${i > cur ? "disabled" : ""}><span class="c">${i < cur ? "✓" : i + 1}</span><span class="t">${LABELS[s].toUpperCase()}</span></button>`;
  }).join("");
  const locked = project?.locked;
  $("pill").className = `pill ${locked ? "on" : project && project.stage !== "project" ? "warn" : ""}`;
  $("pill-text").textContent = locked ? "Locked ✓" : project ? PILLS[project.stage] : "Idle";
}

// ------------------------------------------------------------------ views

function viewProject(): string {
  const s = sample.project;
  return `<div class="hero"><span class="kicker">Step 1 · Project setup</span><h1>Start a <em>new SRS.</em></h1><p>Give the agent a project name and a short brief. It uses these as context for every question and for the generated document.</p></div>
  <div class="card narrow"><label class="f">Project name</label><div class="hint">How this project will be referenced throughout the SRS</div><input id="name" maxlength="80" value="">
  <label class="f">Brief description</label><div class="hint">1–3 sentences about what you're building. The agent uses this to decide what to ask next.</div><textarea id="brief" maxlength="2000" placeholder="e.g. ${esc(s.brief)}"></textarea><div class="hint" style="text-align:right"><span id="cnt">0</span> characters</div>
  <div class="row"><div><label class="f">Your role</label><select id="role"><option>Business Analyst</option><option>Product Manager</option><option>Founder</option><option>Engineer</option></select></div><div><label class="f">Industry</label><select id="industry"><option>E-commerce</option><option>Fintech</option><option>Healthcare</option><option>SaaS</option><option>Logistics</option></select></div></div>
  <div style="display:flex;justify-content:space-between;margin-top:18px"><button class="btn small" data-act="fill-sample">Use the KaariKala sample</button><button class="btn primary" id="go" data-act="create" disabled>Continue to inputs →</button></div>${error ? `<div class="err">${esc(error)}</div>` : ""}</div>`;
}

function viewInputs(p: Project): string {
  const list = p.inputs.length ? p.inputs.map((i) => `<div class="item"><span>${{ doc: "📄", image: "🖼", video: "🎬", audio: "🎵", link: "🔗" }[i.kind]}</span><div><b>${esc(i.name)}</b><small>${esc(i.summary || "No summary")}</small></div><button class="btn small" style="margin-left:auto" data-act="rm-input" data-id="${i.id}">✕</button></div>`).join("") : `<div class="item" style="border:0;color:var(--muted);font-style:italic">No inputs yet. Drop files in the area or pick a sample set to simulate.</div>`;
  return `<div class="hero"><span class="kicker">Step 2 · Client inputs</span><h1>Drop in anything the <em>client shared.</em></h1><p>Documents, wireframes, reference videos, competitor links, spec sheets. The agent reads what it can, extracts key information and uses it to ask smarter questions.</p></div>
  <div class="grid2"><div><div class="drop" id="drop"><div style="font-size:22px;color:var(--amber)">↑</div><b>Drop files or <a data-act="browse">browse</a></b><div class="hint">PDFs · Word docs · slides · images · videos · audio · links</div><div class="chips"><span class="chip">📄 Docs</span><span class="chip">🖼 Images</span><span class="chip">🎬 Videos</span><span class="chip">🎵 Audio</span><span class="chip">🔗 Links</span></div><input id="file" type="file" multiple hidden></div>
  <div style="display:flex;gap:8px;margin-top:10px"><input id="link" placeholder="Paste a link and press Add"><button class="btn" data-act="add-link" style="white-space:nowrap">Add link</button></div></div>
  <div class="card side"><h4>Ingested inputs <span style="font-weight:400;color:var(--muted)">${p.inputs.length} file${p.inputs.length === 1 ? "" : "s"}</span></h4>${list}<div class="hint" style="margin-top:12px;text-transform:uppercase;letter-spacing:.1em;font-size:9px">Or try a sample set</div><button class="btn small" style="width:100%" data-act="load-inputs">+ Load KaariKala sample</button></div></div>
  <div class="footer"><button class="btn small" data-act="goto" data-stage="project">← Back</button><span>Skip if you don't have any client materials. The agent will ask more questions instead.</span><button class="btn primary" data-act="start-clarify">${p.inputs.length ? "Continue to clarifying questions →" : "Skip to clarifying questions →"}</button></div>${error ? `<div class="err">${esc(error)}</div>` : ""}`;
}

function viewClarify(p: Project): string {
  const done = p.qa.filter((q) => q.answer || q.skipped).length;
  const next = p.qa.find((q) => !q.answer && !q.skipped);
  const answered = p.qa.filter((q) => q.answer).length;
  const shown = p.qa.filter((q) => q.answer || q.skipped || q === next);
  const msgs = shown.map((q) => `<div class="q"><div class="tag">🤖 ${esc(q.topic)}</div><div class="bub">${esc(q.question)}</div></div>${q.answer ? `<div class="a">${esc(q.answer)}</div>` : q.skipped ? `<div class="a" style="background:#9aa3ae">Skipped</div>` : ""}`).join("");
  return `<div class="ctx">Context so far <span class="chip">⭐ ${esc(p.name)}</span><span class="chip">Brief · ${esc(p.industry.toLowerCase())}</span><span class="chip">↓ ${p.inputs.length} input${p.inputs.length === 1 ? "" : "s"} analyzed</span></div>
  <div class="prog"><i style="width:${(done / p.qa.length) * 100}%"></i></div><div class="hint" style="text-align:right">${answered} / ${p.qa.length} answered</div>
  <div class="grid2"><div class="card chat"><div class="hd"><div><b>🤖 Clarifier Agent</b><small>● Filling knowledge gaps from your inputs</small></div><span class="hint">${answered} / ${p.qa.length} answered</span></div><div class="msgs" id="msgs">${msgs}</div>
  ${next ? `<div class="compose"><button class="btn small" data-act="skip-q" data-id="${next.id}">Skip</button><button class="btn small" data-act="skip-q" data-id="${next.id}">Don't know</button><input id="ans" placeholder="Type your answer…"><button class="btn primary small" data-act="answer" data-id="${next.id}">Send ▷</button></div>` : `<div class="compose"><span class="hint">All questions handled.</span></div>`}</div>
  <div class="card why">${next ? `<div class="qm">?</div><h5>Why this question?</h5>${esc(next.why)}` : `<div class="qm">✓</div><h5>Done</h5>Every question has an answer or was skipped.`}</div></div>
  <div class="footer"><button class="btn small" data-act="goto" data-stage="inputs">← Back</button><span>${next ? "Finish answering to continue to call history" : "Ready for call history"}</span><span style="display:flex;gap:8px"><button class="btn small" data-act="sample-answers">Fill with KaariKala answers</button><button class="btn ${next ? "" : "primary"}" data-act="to-calls">${next ? "Skip remaining →" : "Continue →"}</button></span></div>${error ? `<div class="err">${esc(error)}</div>` : ""}`;
}

function viewCalls(p: Project): string {
  const newest = Math.max(...transcripts.map((t) => Date.parse(t.date)));
  const within = (t: TRow, days: number) => newest - Date.parse(t.date) <= days * 864e5;
  const list = transcripts.filter((t) => (tFilter === "all" || within(t, tFilter === "week" ? 7 : 30)) && `${t.title} ${t.client} ${t.speaker}`.toLowerCase().includes(tQuery.toLowerCase()));
  const cls = (m: number) => (m >= 80 ? "hi" : m >= 70 ? "mid" : "lo");
  const fmt = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  return `<div class="hero"><span class="kicker">Step 4 · Call history</span><h1>Augment with a <em style="color:var(--amber)">call transcript?</em></h1><p>SRS Creator has your team's recent discovery calls. Pull one in to give the agent even more context, or skip ahead if the clarifying questions were enough.</p></div>
  <div class="note"><b>Do I need call transcripts?</b>Optional. Pick one only if your clarifying session missed key details, e.g. the client explained something nuanced on a call that wasn't in the written brief. Otherwise, skip ahead.</div>
  <input id="tq" style="margin:12px 0" placeholder="Search by client, project, or participant…" value="${esc(tQuery)}">
  <div style="display:flex;gap:6px"><button class="chip" data-act="tf" data-f="all" ${tFilter === "all" ? 'style="background:var(--navy);color:#fff"' : ""}>All · ${transcripts.length}</button><button class="chip" data-act="tf" data-f="week" ${tFilter === "week" ? 'style="background:var(--navy);color:#fff"' : ""}>This week</button><button class="chip" data-act="tf" data-f="month" ${tFilter === "month" ? 'style="background:var(--navy);color:#fff"' : ""}>Last 30 days</button></div>
  <div class="tgrid">${list.map((t) => `<button class="tcard ${p.transcriptId === t.id ? "sel" : ""}" data-act="pick-t" data-id="${t.id}"><span class="badge ${cls(t.match)}">${t.match}%</span><b>${esc(t.title)}</b><small>📅 ${fmt(t.date)} · ⏱ ${t.durationMin} min · 👥 ${t.participants}<br>${esc(t.speaker)} · ${esc(t.org)}</small><q>“${esc(t.quote)}”</q></button>`).join("") || `<div class="hint">No calls match.</div>`}</div>
  <div class="footer"><button class="btn small" data-act="goto" data-stage="clarify">← Back</button><span>${p.transcriptId ? "1 call selected" : "No call selected"}</span><button class="btn primary" data-act="to-template">${p.transcriptId ? "Continue →" : "Skip →"}</button></div>`;
}

function viewTemplate(p: Project): string {
  const t = p.template;
  const icons = ["⭐", "🛒", "🏥", "📦", "💳", "🚀", "🧭", "📚"];
  const styles: [string, string, string][] = [["editorial", "Modern Editorial", "Serif title, generous whitespace"], ["corporate", "Corporate", "Clean sans-serif, accent bar"], ["minimal", "Minimal", "Stripped-back, monochrome"]];
  return `<div class="hero"><span class="kicker">Step 5 · Document template</span><h1>Design the <em>front page.</em></h1><p>Pick an icon and cover style for the SRS. The agent builds the document using your project name and brief.</p></div>
  <div class="tpl"><div class="card"><div class="opt"><span class="num">01</span><div><b>Project icon</b><div class="hint">Appears on the cover and document header</div><div class="icons">${icons.map((i) => `<button class="${t.icon === i ? "sel" : ""}" data-act="icon" data-v="${i}">${i}</button>`).join("")}</div></div></div>
  <div class="opt"><span class="num">02</span><div style="flex:1"><b>Cover display name</b><div class="hint">Override how the project name appears on the front page</div><input id="cover" placeholder="Using project name" value="${esc(t.coverName)}"></div></div>
  <div class="opt"><span class="num">03</span><div style="flex:1"><b>Cover style</b><div class="hint">Visual treatment of the front page</div><div class="styles">${styles.map(([k, n, d]) => `<button class="${t.style === k ? "sel" : ""}" data-act="style" data-v="${k}"><b>${n}</b><small>${d}</small></button>`).join("")}</div></div></div></div>
  <div><div class="hint" style="text-transform:uppercase;letter-spacing:.1em;font-size:9px">Live preview</div><div class="prev ${t.style}"><div class="k">Software requirements specification</div><div style="font-size:26px;margin-top:10px">${esc(t.icon)}</div><h3>${esc(t.coverName || p.name)}</h3><div style="color:var(--muted)">${esc(p.industry.toLowerCase())} · ${esc(p.brief.slice(0, 40))}…</div><hr style="width:30px;margin:10px 0;border:1px solid var(--navy)"><div>Version · v1.0 (Draft)</div><div>Author · BA Team</div></div></div></div>
  <div class="footer"><button class="btn small" data-act="goto" data-stage="calls">← Back</button><span>Cover and style are applied to the exported PDF, Word and HTML files.</span><button class="btn primary" data-act="to-pipeline">Generate SRS →</button></div>`;
}

const AGENTS: [string, string, string, string][] = [["intake", "📥", "Intake", "Structures raw input into unified model"], ["clarifier", "💬", "Clarifier", "Follow-ups until confidence ≥ 85%"], ["tech", "🔬", "Tech Validator", "Validates stack choices early"], ["risk", "⚠️", "Risk / Gap", "Finds missing requirements"], ["drafter", "✍️", "Drafter", "Writes SRS from validated data"]];

function viewPipeline(p: Project): string {
  return `<div class="hero"><span class="kicker">AI workflow · 5 specialised agents</span><h1>Agents are <em>thinking…</em></h1><p>Each agent has one clear job. The clarifier loops with intake until confidence ≥ 85%.</p></div>
  <div class="agents" id="agents">${AGENTS.map(([k, ic, n, d], i) => `<div class="agent" data-k="${k}"><span class="n">0${i + 1}</span><span class="st"></span><div class="ic">${ic}</div><b>${n}</b><small>${d}</small></div>`).join("")}</div>
  <div style="display:flex;justify-content:space-between" class="hint"><b style="text-transform:uppercase;letter-spacing:.1em;font-size:9px">Overall progress</b><b id="pp">0%</b></div><div class="big"><i id="pbar" style="width:0"></i></div>
  <div class="term"><div class="tb"><span style="background:#ff5f57"></span><span style="background:#febc2e"></span><span style="background:#28c840"></span>&nbsp;srs-creator · pipeline · live log</div><div id="log"></div></div>
  <div class="footer"><button class="btn small" data-act="goto" data-stage="template">← Back</button><span id="pmsg">Running the agents…</span><button class="btn primary" id="pnext" data-act="goto" data-stage="draft" disabled>View SRS draft →</button></div>${error ? `<div class="err">${esc(error)}</div>` : ""}`;
}

async function runPipelineUi() {
  if (draftingNow || !project) return;
  draftingNow = true;
  const p = await act(() => api(`projects/${project!.id}/pipeline`, "POST"));
  draftingNow = false;
  if (!p) return;
  project = p;
  const lines = p.pipeline!.lines;
  const log = $("log"); const cards = [...document.querySelectorAll<HTMLElement>(".agent")];
  const order = AGENTS.map((a) => a[0]);
  for (let i = 0; i < lines.length; i++) {
    await new Promise((r) => setTimeout(r, 160));
    if (!document.getElementById("log")) return; // user navigated away
    const l = lines[i];
    log.insertAdjacentHTML("beforeend", `<div class="l"><span class="t">${l.at}</span><span class="a-${l.agent}">[${l.agent}]</span> ${esc(l.text)}</div>`);
    const idx = order.indexOf(l.agent);
    cards.forEach((c, j) => { c.classList.toggle("done", j < idx); c.classList.toggle("run", j === idx); c.querySelector(".st")!.textContent = j < idx ? "✓" : j === idx ? "↻" : ""; });
    const w = Math.round(((i + 1) / lines.length) * 100); $("pbar").style.width = `${w}%`; $("pp").textContent = `${w}%`;
  }
  cards.forEach((c) => { c.classList.remove("run"); c.classList.add("done"); c.querySelector(".st")!.textContent = "✓"; });
  $("pmsg").textContent = `Draft ready · ${pct(p.pipeline!.confidence)} confidence`;
  ($("pnext") as HTMLButtonElement).disabled = false;
}

function reqRows(rows: Req[], cm: Project["comments"]): string {
  return rows.map((r) => `<tr><td>${esc(r.id)}</td><td>${esc(r.text)}${r.note ? `<span class="rnote">${esc(r.note)}</span>` : ""}${cm.filter((c) => c.quote && r.text.includes(c.quote)).map((c) => `<span class="rnote">💬 ${esc(c.text)}</span>`).join("")}</td><td><span class="pri ${r.priority}">${r.priority}</span></td></tr>`).join("");
}

function docHtml(srs: Srs, p: Project): string {
  return srs.sections.map((s, i) => {
    let x = s.body.map((b) => `<p>${esc(b)}</p>`).join("");
    if (s.id === "s3") x += `<table><thead><tr><th>ID</th><th>Requirement</th><th>Pri</th></tr></thead><tbody>${reqRows(srs.functional, p.comments)}</tbody></table>`;
    if (s.id === "s4") x += `<table><thead><tr><th>ID</th><th>Requirement</th><th>Pri</th></tr></thead><tbody>${reqRows(srs.nonFunctional, p.comments)}</tbody></table>`;
    if (s.id === "s5") x += `<table><thead><tr><th>Layer</th><th>Recommendation</th><th>Rationale</th></tr></thead><tbody>${srs.stack.map((r) => `<tr><td>${esc(r.layer)}</td><td>${esc(r.recommendation)}</td><td>${esc(r.rationale)}</td></tr>`).join("")}</tbody></table>`;
    if (s.id === "s6") x += `<p><b>Risks</b></p><ul>${srs.risks.map((r) => `<li><b>${esc(r.id)}</b> ${esc(r.text)} <i>Mitigation: ${esc(r.mitigation)}</i></li>`).join("")}</ul><p><b>Open points</b></p><ul>${srs.openPoints.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>`;
    if (s.id === "s7") x = `<ul>${s.body.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>`;
    return `<h2 id="${s.id}"><span>${String(i + 1).padStart(2, "0")}</span>${esc(s.title)}</h2>${x}`;
  }).join("");
}

function viewDraft(p: Project): string {
  const v = p.versions[p.versions.length - 1]; const srs = v.srs;
  const metrics: [string, string][] = [["Functional reqs", String(srs.functional.length)], ["Non-functional", String(srs.nonFunctional.length)], ["Open points", String(srs.openPoints.length)], ["Risks flagged", String(srs.risks.length)], ["Confidence", pct(srs.confidence)]];
  return `<div class="dh"><div><span class="hint" style="font-size:9px;letter-spacing:.12em;text-transform:uppercase">Draft ${v.label} · ${v.date}</span><h2>${esc(srs.title)}<span class="conf">✓ ${pct(srs.confidence)} confidence</span></h2></div><div style="display:flex;gap:6px"><button class="btn small" data-act="export" data-f="html">⬇ PDF</button><button class="btn small" data-act="export" data-f="doc">⬇ DOC</button><button class="btn small" data-act="export" data-f="md">⬇ Markdown</button></div></div>
  <div class="doc"><div class="toc"><button class="btn primary small" style="width:100%" data-act="start-review">Start client review →</button><h6>CONTENTS</h6>${srs.sections.map((s, i) => `<a data-act="jump" data-id="${s.id}">${i + 1}&nbsp;&nbsp;${esc(s.title)}</a>`).join("")}<h6>METRICS</h6>${metrics.map(([k, n]) => `<div class="m"><span>${k}</span><b>${n}</b></div>`).join("")}</div>
  <div class="main" id="docmain">${docHtml(srs, p)}</div>
  <div class="cm"><h6 style="margin:0 0 8px;font-size:9px;letter-spacing:.14em">COMMENTS &amp; EDITS</h6>${p.comments.length ? p.comments.map((c) => `<div style="margin-bottom:10px"><i>“${esc(c.quote.slice(0, 60))}”</i><br>${esc(c.text)}</div>`).join("") : `<i>Select text in the document to leave a comment or send to the agent for rewriting.</i>`}<div id="cbox" style="margin-top:10px"></div></div></div>${error ? `<div class="err">${esc(error)}</div>` : ""}`;
}

const REVIEW_STEPS: [string, string][] = [["📄", "Draft created"], ["✏️", "Published to client"], ["👁", "Client reviewing"], ["💬", "Feedback received"]];

function viewReview(p: Project): string {
  if (p.locked) return viewLocked(p);
  const level = { none: 0, published: 1, reviewing: 2, feedback: 3, approved: 3 }[p.reviewState];
  const pending = p.feedback.filter((f) => !f.applied);
  const cur = p.versions[p.versions.length - 1];
  return `<div class="hero"><span class="kicker">Step 8 · Review &amp; lock</span><h1>Client <em style="color:var(--green)">review</em> in progress…</h1><p>The approval loop: feedback produces a new draft version; approval locks the baseline. Current draft: <b>${cur.label}</b>.</p></div>
  <div class="flow">${REVIEW_STEPS.map(([ic, l], i) => `<div class="node"><div class="o" style="${i <= level ? "" : "background:#d6d9de"}">${ic}</div>${l}</div>`).join("")}</div>
  ${p.feedback.length ? `<div class="fb"><h6>💬 Client feedback · ${p.feedback.length} comment${p.feedback.length === 1 ? "" : "s"}</h6>${p.feedback.map((f) => `<div class="c"><b>${esc(f.author)}</b> <small>on ${esc(f.on)}${f.applied ? " · applied" : ""}</small><br>${esc(f.text)}</div>`).join("")}</div>` : ""}
  <div class="card narrow" style="margin-top:16px;max-width:540px"><b>Add client feedback</b><div class="row" style="margin-top:8px"><input id="fa" placeholder="Author" value="Client"><input id="fo" placeholder="On (e.g. FR-006)"></div><textarea id="ft" style="min-height:60px;margin-top:8px" placeholder="What should change?"></textarea><button class="btn small" style="margin-top:8px" data-act="add-fb">Add feedback</button></div>
  <div class="footer"><button class="btn small" data-act="goto" data-stage="draft">← Back to draft</button><span style="display:flex;gap:8px">${p.reviewState === "none" ? `<button class="btn" data-act="start-review">Publish to client</button>` : ""}${p.reviewState !== "feedback" && p.reviewState !== "none" ? `<button class="btn" data-act="advance">Simulate client review →</button>` : ""}${pending.length ? `<button class="btn primary" data-act="apply-fb">Apply ${pending.length} feedback → new version</button>` : `<button class="btn primary" data-act="approve">Approve &amp; lock ${cur.label} as v1.0</button>`}</span></div>${error ? `<div class="err">${esc(error)}</div>` : ""}`;
}

function viewLocked(p: Project): string {
  const cur = p.versions[p.versions.length - 1];
  const crs = p.changeRequests;
  const steps = [["Raise CR", "", "#1f3354"], ["Flag in SRS", "(CR-001)", "#14718c"], ["BA Processes", "", "#d97706"], ["New Version", "Generated", "#0f7b5f"], ["Client Approves", "New Version", "#0f7b5f"]];
  return `<div class="lock"><span class="kicker">SRS locked · read-only</span><div class="ic">🔒</div><h1>${esc(p.versions.filter((v) => v.locked).slice(-1)[0].label)} approved &amp; <em>locked.</em></h1><p class="hint">${esc(p.name)} SRS is now the project baseline.<br>All future changes go through the Change Request flow.</p>
  <div class="vers">${p.versions.map((v) => `<div class="ver ${v.locked && v === p.versions.filter((x) => x.locked).slice(-1)[0] ? "cur" : ""}"><b>${v.label}</b>${v.date}<br>${esc(v.note)}${v.locked ? " 🔒" : ""}</div>`).join("")}</div>
  <div style="margin-bottom:12px"><button class="btn small" data-act="export" data-f="html">⬇ PDF</button> <button class="btn small" data-act="export" data-f="doc">⬇ DOC</button> <button class="btn small" data-act="export" data-f="md">⬇ Markdown</button> <button class="btn small" data-act="goto" data-stage="draft">View document</button></div></div>
  <div class="crflow"><h6>Change request flow — after lock</h6><div class="crsteps">${steps.map(([a, b, c], i) => `<div><div class="b" style="background:${c}">${i + 1}</div><b>${a}</b><br><small>${b}</small></div>`).join("")}</div><div class="hint" style="text-align:center;margin-top:12px;border-top:1px solid #eee;padding-top:8px;font-style:italic">Old versions are never deleted. They stay available for audit.</div></div>
  <div class="card" style="max-width:620px;margin:0 auto"><b>Change requests</b>${crs.map((c) => `<div class="item"><div><b>${esc(c.id)}</b> ${esc(c.title)} <small>${esc(c.description)} · on ${esc(c.flaggedIn)} · ${c.status}${c.version ? " → " + c.version : ""}</small></div>${c.status === "flagged" ? `<button class="btn small" style="margin-left:auto" data-act="cr-process" data-id="${c.id}">Process</button>` : c.status === "processed" ? `<button class="btn small" style="margin-left:auto" data-act="cr-approve" data-id="${c.id}">Client approves</button>` : ""}</div>`).join("") || `<div class="hint" style="margin-top:6px">None yet.</div>`}
  <div class="row" style="margin-top:10px"><input id="crt" placeholder="Title"><input id="cro" placeholder="Requirement (e.g. FR-006)"></div><textarea id="crd" style="min-height:50px;margin-top:8px" placeholder="Describe the change, e.g. Add Telugu to Phase 2 languages"></textarea><button class="btn primary small" style="margin-top:8px" data-act="cr-raise">Raise change request</button>${error ? `<div class="err">${esc(error)}</div>` : ""}</div>`;
}

// ------------------------------------------------------------------ render + events

function render() {
  chrome();
  const v = $("view");
  if (!project) { v.innerHTML = viewProject(); wireProject(); return; }
  const views: Record<Stage, (p: Project) => string> = { project: () => viewProject(), inputs: viewInputs, clarify: viewClarify, calls: viewCalls, template: viewTemplate, pipeline: viewPipeline, draft: viewDraft, review: viewReview };
  v.innerHTML = views[project.stage](project);
  if (project.stage === "project") wireProject();
  if (project.stage === "pipeline") void runPipelineUi();
  if (project.stage === "clarify") { const m = document.getElementById("msgs"); if (m) m.scrollTop = m.scrollHeight; $("ans")?.focus(); }
  if (project.stage === "inputs") wireDrop();
  if (project.stage === "draft") wireSelection();
  if (project.stage === "calls") $("tq").addEventListener("input", (e) => { tQuery = (e.target as HTMLInputElement).value; const pos = (e.target as HTMLInputElement).selectionStart; render(); const t = $("tq") as HTMLInputElement; t.focus(); t.setSelectionRange(pos, pos); });
}

function wireProject() {
  const check = () => { ($("go") as HTMLButtonElement).disabled = !(($("name") as HTMLInputElement).value.trim() && ($("brief") as HTMLTextAreaElement).value.trim().length >= 10); $("cnt").textContent = String(($("brief") as HTMLTextAreaElement).value.length); };
  $("name").addEventListener("input", check); $("brief").addEventListener("input", check);
}
function wireDrop() {
  const d = $("drop"); const f = $("file") as HTMLInputElement;
  d.addEventListener("dragover", (e) => { e.preventDefault(); d.classList.add("over"); }); d.addEventListener("dragleave", () => d.classList.remove("over"));
  d.addEventListener("drop", (e) => { e.preventDefault(); d.classList.remove("over"); void addFiles([...(e.dataTransfer?.files ?? [])]); });
  f.addEventListener("change", () => void addFiles([...(f.files ?? [])]));
}
const KIND = (n: string): "doc" | "image" | "video" | "audio" => (/\.(png|jpe?g|gif|webp|svg)$/i.test(n) ? "image" : /\.(mp4|mov|webm)$/i.test(n) ? "video" : /\.(mp3|wav|m4a)$/i.test(n) ? "audio" : "doc");
async function addFiles(files: File[]) {
  for (const f of files) {
    const text = /\.(txt|md|csv|json)$/i.test(f.name) ? (await f.text()).slice(0, 600) : "";
    const p = await act(() => api(`projects/${project!.id}/inputs`, "POST", { name: f.name, kind: KIND(f.name), summary: text || `${(f.size / 1024).toFixed(0)} KB file; only the name was recorded (content is not read in the browser).` }));
    if (p) project = p;
  }
  render();
}
function wireSelection() {
  const main = $("docmain");
  main.addEventListener("mouseup", () => {
    const sel = window.getSelection(); const text = sel?.toString().trim() ?? "";
    if (text.length < 3) return;
    const sec = (sel!.anchorNode?.parentElement?.closest("h2, p, table, ul") as HTMLElement | null);
    let id = "s1"; let el: Element | null = sec; while (el && el !== main) { if (el.previousElementSibling?.tagName === "H2") { id = el.previousElementSibling.id; break; } el = el.previousElementSibling ?? el.parentElement; }
    $("cbox").innerHTML = `<div class="hint">“${esc(text.slice(0, 80))}”</div><textarea id="ctext" style="min-height:50px" placeholder="Comment or rewrite instruction"></textarea><div style="display:flex;gap:6px;margin-top:6px"><button class="btn small primary" data-act="comment" data-sec="${id}" data-q="${esc(text.slice(0, 600))}">Comment</button><button class="btn small" data-act="rewrite" data-q="${esc(text.slice(0, 600))}">Rewrite with Claude</button></div><div id="rw" class="hint"></div>`;
  });
}

document.addEventListener("click", async (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act]"); if (!el) return;
  const a = el.dataset.act!; const id = project?.id;
  const go = async (fn: () => Promise<Project>) => { const p = await act(fn); if (p) { project = p; render(); } };
  const val = (i: string) => ($(i) as HTMLInputElement).value;
  switch (a) {
    case "fill-sample": ($("name") as HTMLInputElement).value = sample.project.name; ($("brief") as HTMLTextAreaElement).value = sample.project.brief; ($("role") as HTMLSelectElement).value = sample.project.role; ($("industry") as HTMLSelectElement).value = sample.project.industry; $("name").dispatchEvent(new Event("input")); break;
    case "create": return go(() => api("projects", "POST", { name: val("name"), brief: val("brief"), role: val("role"), industry: val("industry") }));
    case "goto": return go(() => api(`projects/${id}/stage`, "POST", { stage: el.dataset.stage }));
    case "browse": $("file").click(); break;
    case "load-inputs": return go(() => api(`projects/${id}/inputs`, "POST", { sample: true }));
    case "add-link": { const u = val("link").trim(); if (!u) break; return go(() => api(`projects/${id}/inputs`, "POST", { name: u, kind: "link", summary: "Link recorded; the page is not fetched." })); }
    case "rm-input": return go(() => api(`projects/${id}/inputs/${el.dataset.id}`, "DELETE"));
    case "start-clarify": return go(() => api(`projects/${id}/clarify/start`, "POST"));
    case "answer": { const t = val("ans").trim(); if (!t) break; return go(() => api(`projects/${id}/clarify/answer`, "POST", { id: el.dataset.id, answer: t })); }
    case "skip-q": return go(() => api(`projects/${id}/clarify/answer`, "POST", { id: el.dataset.id, skip: true }));
    case "sample-answers": return go(() => api(`projects/${id}/clarify/sample`, "POST"));
    case "to-calls": return go(() => api(`projects/${id}/stage`, "POST", { stage: "calls" }));
    case "tf": tFilter = el.dataset.f as typeof tFilter; render(); break;
    case "pick-t": return go(() => api(`projects/${id}/transcript`, "POST", { id: project!.transcriptId === el.dataset.id ? null : el.dataset.id }).then((p) => ({ ...p, stage: "calls" as Stage })));
    case "to-template": return go(() => api(`projects/${id}/stage`, "POST", { stage: "template" }));
    case "icon": project!.template.icon = el.dataset.v!; render(); break;
    case "style": project!.template.style = el.dataset.v as Project["template"]["style"]; project!.template.coverName = val("cover"); render(); break;
    case "to-pipeline": return go(() => api(`projects/${id}/template`, "POST", { icon: project!.template.icon, coverName: val("cover"), style: project!.template.style }));
    case "jump": $(el.dataset.id!).scrollIntoView({ behavior: "smooth", block: "start" }); break;
    case "export": window.open(`/api/projects/${id}/export?format=${el.dataset.f}`, "_blank"); if (el.dataset.f === "html") toast("Use the browser's Print → Save as PDF"); break;
    case "start-review": await go(() => api(`projects/${id}/review/start`, "POST").then((p) => ({ ...p, stage: "review" as Stage }))); await api(`projects/${id}/stage`, "POST", { stage: "review" }); break;
    case "advance": return go(() => api(`projects/${id}/review/advance`, "POST"));
    case "add-fb": return go(() => api(`projects/${id}/review/feedback`, "POST", { author: val("fa"), on: val("fo"), text: val("ft") }));
    case "apply-fb": return go(() => api(`projects/${id}/review/apply`, "POST"));
    case "approve": return go(() => api(`projects/${id}/review/approve`, "POST"));
    case "cr-raise": return go(() => api(`projects/${id}/change-requests`, "POST", { title: val("crt"), description: val("crd"), on: val("cro") }));
    case "cr-process": return go(() => api(`projects/${id}/change-requests/process`, "POST", { id: el.dataset.id }));
    case "cr-approve": return go(() => api(`projects/${id}/change-requests/approve`, "POST", { id: el.dataset.id }));
    case "comment": return go(() => api(`projects/${id}/comments`, "POST", { section: el.dataset.sec, quote: el.dataset.q, text: val("ctext") || "(no text)" }));
    case "rewrite": {
      try { const r = await api<{ text: string }>(`projects/${id}/comments/rewrite`, "POST", { passage: el.dataset.q, instruction: val("ctext") || "Make this clearer and testable." }); $("rw").textContent = r.text; } catch (err) { $("rw").textContent = (err as Error).message; }
      break;
    }
  }
});

async function init() {
  [sample, transcripts] = await Promise.all([api<Sample>("sample"), api<TRow[]>("transcripts")]);
  const last = new URLSearchParams(location.search).get("project");
  if (last) { try { project = await api(`projects/${last}`); } catch { /* start fresh */ } }
  render();
}
void init();
