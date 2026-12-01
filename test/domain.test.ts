import assert from "node:assert/strict";
import { test } from "node:test";

import { CONFIDENCE_THRESHOLD, buildQuestions, confidence } from "../src/domain/clarifier.js";
import { toHtml, toMarkdown } from "../src/domain/render.js";
import { SAMPLE_ANSWERS, SAMPLE_INPUTS, SAMPLE_PROJECT, SAMPLE_TRANSCRIPTS } from "../src/domain/sample.js";
import { runPipeline } from "../src/domain/srs.js";
import type { Project } from "../src/domain/types.js";
import * as V from "../src/domain/versions.js";

function kaarikala(withTranscript = true): Project {
  const p = V.newProject("kaarikala-test", SAMPLE_PROJECT, new Date("2026-04-22T09:00:00Z"));
  p.inputs = SAMPLE_INPUTS.map((i) => ({ ...i }));
  p.qa = buildQuestions(p.industry).map((q) => ({ ...q, answer: SAMPLE_ANSWERS[q.id] }));
  if (withTranscript) p.transcriptId = "tr-1";
  return p;
}

test("clarifier: e-commerce pack asks the six walkthrough questions in order", () => {
  assert.deepEqual(buildQuestions("E-commerce").map((q) => q.topic), ["Target users", "Scale & timeline", "Payments", "Logistics", "Seller payouts", "Localisation"]);
  assert.equal(buildQuestions("Fintech").length, 6);
  assert.match(buildQuestions("E-commerce")[2].why, /FR-003/);
});

test("confidence rises with inputs, answers and a transcript, and is capped", () => {
  const p = kaarikala();
  assert.equal(confidence(3, [], false), 0.55);
  assert.equal(confidence(3, p.qa, false), 0.85);
  assert.equal(confidence(3, p.qa, true), 0.91);
  assert.ok(confidence(3, p.qa, false) >= CONFIDENCE_THRESHOLD);
  assert.ok(confidence(99, p.qa, true) <= 0.97);
});

test("pipeline: KaariKala yields the walkthrough's draft (14 FR, 8 NFR, 3 open points, 2 risks, 91%)", () => {
  const { srs, run } = runPipeline(kaarikala(), Date.UTC(2026, 3, 22, 21, 30, 30));
  assert.equal(srs.functional.length, 14);
  assert.equal(srs.nonFunctional.length, 8);
  assert.equal(srs.openPoints.length, 3);
  assert.equal(srs.risks.length, 2);
  assert.equal(srs.confidence, 0.91);
  const fr = Object.fromEntries(srs.functional.map((r) => [r.id, r.text]));
  assert.match(fr["FR-001"], /guests for orders ≤ ₹2,000/);
  assert.match(fr["FR-003"], /UPI.*Razorpay/);
  assert.match(fr["FR-004"], /Shiprocket/);
  assert.match(fr["FR-005"], /T\+7/);
  assert.match(fr["FR-006"], /^10% platform commission/);
  assert.match(fr["FR-008"], /English and Hindi at launch; Tamil in Phase 2/);
  assert.deepEqual(srs.stack.map((r) => r.layer), ["Frontend", "Backend", "Database", "Payments", "Logistics", "Infra"]);
  assert.equal(srs.stack[3].recommendation, "Razorpay");
  assert.equal(run.lines[0].at, "21:30:30");
  assert.ok(run.lines.some((l) => l.agent === "clarifier" && /55% → 91% ✓/.test(l.text)));
  assert.ok(run.lines.every((l) => ["pipeline", "intake", "clarifier", "tech", "risk", "drafter"].includes(l.agent)));
});

test("pipeline is deterministic", () => {
  const a = runPipeline(kaarikala(), 0).srs;
  const b = runPipeline(kaarikala(), 0).srs;
  assert.deepEqual(a, b);
});

test("without a transcript the 10% commission is unknown and the draft says so", () => {
  const { srs } = runPipeline(kaarikala(false));
  assert.match(srs.functional.find((r) => r.id === "FR-006")!.text, /configurable platform commission/);
  assert.match(srs.functional.find((r) => r.id === "FR-001")!.text, /register, sign in/);
  assert.equal(srs.confidence, 0.85);
});

test("unanswered questions become open points and lower confidence", () => {
  const p = kaarikala(); p.qa[2].answer = undefined; p.qa[2].skipped = true;
  const { srs } = runPipeline(p);
  assert.ok(srs.openPoints.some((o) => o.includes('"Payments"')));
  assert.ok(srs.confidence < 0.91);
  assert.match(srs.functional.find((r) => r.id === "FR-003")!.text, /credit\/debit card/);
});

test("a long scope with a small team is flagged as a risk", () => {
  const p = kaarikala(); p.qa[1].answer = "MVP in 3 months · team of 4 (2 devs).";
  assert.match(runPipeline(p).srs.risks[0].text, /14 functional requirements in 3 months with 2 developers/);
});

test("review loop: feedback creates v0.2, approval locks v1.0, history is kept", () => {
  const p = kaarikala();
  const { srs } = runPipeline(p);
  V.addDraft(p, srs, new Date("2026-04-22"));
  V.loadSampleFeedback(p);
  assert.throws(() => V.approve(p), /open feedback/);
  const v2 = V.applyAllFeedback(p, new Date("2026-04-23"));
  assert.equal(v2.label, "v0.2");
  assert.equal(v2.note, "Commission rate & language updates");
  assert.match(v2.srs.functional.find((r) => r.id === "FR-006")!.text, /10% platform commission.*; 4% for the first 50 sellers as a launch incentive\.$/);
  assert.match(v2.srs.functional.find((r) => r.id === "FR-008")!.text, /Tamil and Kannada in Phase 2/);
  assert.match(v2.srs.functional.find((r) => r.id === "FR-014")!.text, /Tamil and Kannada/);
  assert.match(p.versions[0].srs.functional[5].text, /^10% platform commission shall be deducted from each completed order\.$/, "v0.1 is untouched");
  const v1 = V.approve(p, new Date("2026-04-23"));
  assert.equal(v1.label, "v1.0"); assert.ok(p.locked);
  assert.deepEqual(p.versions.map((v) => v.label), ["v0.1", "v0.2", "v1.0"]);
  assert.throws(() => V.applyAllFeedback(p), /locked/);
});

test("change requests: only after lock, then flag → process → approve with a new baseline", () => {
  const p = kaarikala();
  V.addDraft(p, runPipeline(p).srs);
  assert.throws(() => V.raiseChangeRequest(p, { title: "x", description: "y", on: "FR-008" }), /locked/);
  V.approve(p);
  const cr = V.raiseChangeRequest(p, { title: "Telugu", description: "Please add Telugu to Phase 2 languages", on: "FR-008" });
  assert.equal(cr.id, "CR-001");
  const v = V.processChangeRequest(p, "CR-001");
  assert.equal(v.label, "v1.1"); assert.equal(v.locked, false);
  assert.match(v.srs.functional.find((r) => r.id === "FR-008")!.text, /Tamil and Telugu in Phase 2/);
  assert.throws(() => V.approveChangeRequest(p, "CR-002"), /not been processed/);
  assert.equal(V.approveChangeRequest(p, "CR-001").locked, true);
  assert.equal(p.versions.length, 3);
});

test("feedback that matches no pattern is kept as a note on the requirement", () => {
  const p = kaarikala(); V.addDraft(p, runPipeline(p).srs);
  p.feedback = [{ id: "f1", author: "A", on: "FR-009", text: "Please add a colour filter." }];
  assert.equal(V.applyAllFeedback(p).srs.functional.find((r) => r.id === "FR-009")!.note, "Client note: Please add a colour filter.");
});

test("render: Markdown and HTML contain the requirements, cover and escape markup", () => {
  const p = kaarikala(); p.template = { icon: "🛒", coverName: "Kaari<b>Kala", style: "corporate" };
  const { srs } = runPipeline(p);
  const meta = { version: "v0.1", date: "2026-04-22", author: "BA Team", template: p.template };
  const md = toMarkdown(srs, meta);
  assert.match(md, /^# KaariKala — Software Requirements Specification/);
  assert.match(md, /\| FR-006 \| 10% platform commission/);
  assert.equal((md.match(/^\| FR-/gm) ?? []).length, 14);
  const html = toHtml(srs, meta);
  assert.match(html, /class="cover corporate"/);
  assert.match(html, /Kaari&lt;b&gt;Kala/);
  assert.doesNotMatch(html, /<b>Kala/);
  assert.match(toHtml(srs, meta, { word: true }), /urn:schemas-microsoft-com:office:word/);
});

test("sample transcripts are well formed", () => {
  assert.equal(SAMPLE_TRANSCRIPTS.length, 6);
  for (const t of SAMPLE_TRANSCRIPTS) assert.ok(t.match >= 60 && t.match <= 100 && t.facts.length > 0);
});

// ------------------------------------------------------------------ QA regression tests

function draftedProject(answers: Record<string, string> = SAMPLE_ANSWERS): Project {
  const p = V.newProject("qa-project", { ...SAMPLE_PROJECT });
  p.inputs = SAMPLE_INPUTS.map((i) => ({ ...i }));
  p.qa = buildQuestions(p.industry).map((q) => ({ ...q, answer: answers[q.id] }));
  p.transcriptId = SAMPLE_TRANSCRIPTS[0].id;
  const { srs } = runPipeline(p);
  V.addDraft(p, srs);
  return p;
}

test("regression: 'add it to Phase 2' is not read as the language \"It\"", () => {
  const p = draftedProject();
  p.feedback = [{ id: "fb-1", author: "Client", on: "FR-008", text: "Please add it to Phase 2" }];
  const v = V.applyAllFeedback(p);
  assert.ok(!v.srs.functional.some((r) => /\bIt\b/.test(r.text)));
  assert.equal(v.srs.functional.find((r) => r.id === "FR-008")!.note, "Client note: Please add it to Phase 2");
});

test("regression: feedback that cannot be applied is never silently dropped", () => {
  const p = draftedProject();
  // a known language that is already listed changes nothing, and so must not count as handled
  p.feedback = [{ id: "fb-1", author: "Client", on: "FR-008", text: "add Tamil to Phase 2" }, { id: "fb-2", author: "Client", on: "NOPE-1", text: "Make it pop" }];
  const v = V.applyAllFeedback(p);
  const fr8 = v.srs.functional.find((r) => r.id === "FR-008")!;
  assert.ok(fr8.note?.includes("add Tamil to Phase 2"), "kept as a note on the requirement");
  assert.ok(v.srs.openPoints.some((o) => o.includes("Make it pop")), "unknown target surfaces as an open point");
});

test("regression: team size and timeline come from the scale answer, not unrelated numbers", () => {
  const p = draftedProject({ ...SAMPLE_ANSWERS, scale: "5 months, 3 developers, budget ₹10–15 lakh.", users: "Buyers use up to 3 devices and keep 12 months of order history." });
  const { srs } = runPipeline(p);
  assert.ok(srs.assumptions[0].includes("5 months") && srs.assumptions[0].includes("3 developers"), srs.assumptions[0]);
  assert.ok(!srs.assumptions[0].includes("team of 5"), "no invented team size (was devs + 2)");
  assert.ok(srs.sections[1].body.some((b) => b.includes("₹10–15 lakh")));
});

test("regression: budgets in other currencies are understood", () => {
  const p = draftedProject({ ...SAMPLE_ANSWERS, scale: "4 months, 2 developers, budget $40k-60k" });
  assert.ok(runPipeline(p).srs.sections[1].body.some((b) => b.includes("$40 k–60 k") || b.includes("$40k–60 k") || /\$40.*60/.test(b)));
});

test("regression: requirementIds lists functional and non-functional ids", () => {
  const ids = V.requirementIds(draftedProject().versions[0].srs);
  assert.ok(ids.includes("FR-001") && ids.includes("NFR-008"));
});
