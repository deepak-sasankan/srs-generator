import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { AnthropicProvider } from "../src/llm/anthropic.js";
import { createApp } from "../src/server/app.js";

async function boot(llm?: AnthropicProvider) {
  const dir = mkdtempSync(join(tmpdir(), "srs-"));
  const web = mkdtempSync(join(tmpdir(), "srs-web-"));
  const fs = await import("node:fs");
  fs.writeFileSync(join(web, "index.html"), "<h1>app</h1>");
  const server = createApp({ dataDir: dir, webDir: web, llm });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (path: string, method = "GET", body?: unknown) => {
    const r = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const ct = r.headers.get("content-type") ?? "";
    return { status: r.status, data: ct.includes("json") ? ((await r.json()) as any) : await r.text(), headers: r.headers };
  };
  return { call, dir, close: () => server.close() };
}

test("full KaariKala walkthrough through the API", async () => {
  const s = await boot();
  try {
    const sample = (await s.call("/api/sample")).data;
    const created = await s.call("/api/projects", "POST", sample.project);
    assert.equal(created.status, 201);
    const id = created.data.id as string;
    const base = `/api/projects/${id}`;

    assert.equal((await s.call(`${base}/inputs`, "POST", { sample: true })).data.inputs.length, 3);
    assert.equal((await s.call(`${base}/clarify/start`, "POST")).data.qa.length, 6);
    let p = (await s.call(`${base}/clarify/answer`, "POST", { id: "users", answer: sample.answers.users })).data;
    assert.equal(p.qa[0].answer, sample.answers.users);
    p = (await s.call(`${base}/clarify/sample`, "POST")).data;
    assert.ok(p.qa.every((q: any) => q.answer));
    assert.equal((await s.call(`${base}/transcript`, "POST", { id: "tr-1" })).data.transcriptId, "tr-1");
    assert.equal((await s.call(`${base}/template`, "POST", { icon: "⭐", coverName: "", style: "editorial" })).data.stage, "pipeline");

    p = (await s.call(`${base}/pipeline`, "POST")).data;
    assert.equal(p.stage, "draft");
    assert.equal(p.versions[0].label, "v0.1");
    assert.equal(p.pipeline.confidence, 0.91);
    assert.equal(p.versions[0].srs.functional.length, 14);

    p = (await s.call(`${base}/review/start`, "POST")).data;
    assert.equal(p.reviewState, "published");
    p = (await s.call(`${base}/review/advance`, "POST")).data;
    assert.equal(p.reviewState, "reviewing");
    p = (await s.call(`${base}/review/advance`, "POST")).data;
    assert.equal(p.reviewState, "feedback");
    assert.equal(p.feedback.length, 2);
    assert.equal((await s.call(`${base}/review/approve`, "POST")).status, 400, "open feedback blocks approval");
    p = (await s.call(`${base}/review/apply`, "POST")).data;
    assert.deepEqual(p.versions.map((v: any) => v.label), ["v0.1", "v0.2"]);
    p = (await s.call(`${base}/review/approve`, "POST")).data;
    assert.ok(p.locked); assert.equal(p.versions[2].label, "v1.0");

    assert.equal((await s.call(`${base}/review/feedback`, "POST", { author: "A", on: "FR-001", text: "x" })).status, 400);
    const cr = await s.call(`${base}/change-requests`, "POST", { title: "Telugu", description: "Please add Telugu to Phase 2 languages", on: "FR-008" });
    assert.equal(cr.status, 201);
    p = (await s.call(`${base}/change-requests/process`, "POST", { id: "CR-001" })).data;
    assert.equal(p.changeRequests[0].version, "v1.1");
    p = (await s.call(`${base}/change-requests/approve`, "POST", { id: "CR-001" })).data;
    assert.equal(p.changeRequests[0].status, "approved");

    const md = await s.call(`${base}/export?format=md`);
    assert.match(md.headers.get("content-disposition")!, /KaariKala-SRS-v1\.1\.md/);
    assert.match(md.data, /Tamil, Kannada and Telugu in Phase 2/);
    assert.match((await s.call(`${base}/export?format=md&version=v0.1`)).data, /^# KaariKala/);
    assert.equal((await s.call(`${base}/export?format=pdf`)).status, 400);
    assert.match((await s.call(`${base}/export?format=doc`)).headers.get("content-type")!, /msword/);

    assert.equal((await s.call("/api/projects")).data[0].locked, true);
    assert.equal(readdirSync(s.dir).filter((f) => f.endsWith(".json")).length, 1);
    assert.equal(JSON.parse(readFileSync(join(s.dir, `${id}.json`), "utf8")).versions.length, 4);
  } finally { s.close(); }
});

test("validation, ids, unknown routes and static serving", async () => {
  const s = await boot();
  try {
    assert.equal((await s.call("/api/projects", "POST", { name: "", brief: "short", role: "BA", industry: "x" })).status, 400);
    assert.equal((await s.call("/api/projects", "POST", { name: "A", brief: "x".repeat(20), role: "BA" })).status, 400);
    assert.equal((await s.call("/api/projects/..%2Fetc%2Fpasswd")).status, 404);
    assert.equal((await s.call("/api/projects/nope-nope-nope")).status, 404);
    assert.equal((await s.call("/api/nothing")).status, 404);
    const { data } = await s.call("/api/projects", "POST", { name: "T", brief: "a brief that is long enough", role: "BA", industry: "SaaS" });
    assert.equal((await s.call(`/api/projects/${data.id}/stage`, "POST", { stage: "bogus" })).status, 400);
    assert.equal((await s.call(`/api/projects/${data.id}/inputs`, "POST", { name: "a", kind: "exe" })).status, 400);
    assert.equal((await s.call(`/api/projects/${data.id}/clarify/start`, "POST")).data.qa[2].topic, "Integrations");
    assert.equal((await s.call("/")).data, "<h1>app</h1>");
    assert.equal((await s.call("/..%2f..%2fpackage.json")).data, "<h1>app</h1>");
  } finally { s.close(); }
});

test("rewrite needs a provider; with one it calls the Anthropic Messages API", async () => {
  const none = await boot();
  const { data } = await none.call("/api/projects", "POST", { name: "T", brief: "a brief that is long enough", role: "BA", industry: "SaaS" });
  assert.equal((await none.call(`/api/projects/${data.id}/comments/rewrite`, "POST", { passage: "x", instruction: "y" })).status, 501);
  none.close();

  let seen: any;
  const llm = new AnthropicProvider("test-key", "claude-sonnet-5-5", async (url, init) => {
    seen = { url, headers: init.headers, body: JSON.parse(init.body) };
    return { ok: true, status: 200, json: async () => ({ content: [{ type: "text", text: "FR-006 The platform shall deduct 10% commission." }] }) };
  });
  const s = await boot(llm);
  try {
    const p = (await s.call("/api/projects", "POST", { name: "T", brief: "a brief that is long enough", role: "BA", industry: "SaaS" })).data;
    const r = await s.call(`/api/projects/${p.id}/comments/rewrite`, "POST", { passage: "commission is 10%", instruction: "Use shall" });
    assert.equal(r.data.text, "FR-006 The platform shall deduct 10% commission.");
    assert.equal(seen.url, "https://api.anthropic.com/v1/messages");
    assert.equal(seen.headers["x-api-key"], "test-key");
    assert.match(seen.body.messages[0].content, /commission is 10%/);
  } finally { s.close(); }

  const failing = new AnthropicProvider("k", "m", async () => ({ ok: false, status: 429, json: async () => ({}) }));
  await assert.rejects(failing.rewrite("a", "b"), /HTTP 429/);
});

async function drafted(s: Awaited<ReturnType<typeof boot>>) {
  const sample = (await s.call("/api/sample")).data;
  const id = (await s.call("/api/projects", "POST", sample.project)).data.id as string;
  const base = `/api/projects/${id}`;
  await s.call(`${base}/inputs`, "POST", { sample: true });
  await s.call(`${base}/clarify/start`, "POST");
  await s.call(`${base}/clarify/sample`, "POST");
  await s.call(`${base}/pipeline`, "POST");
  return base;
}

test("regression: feedback, change requests and comments are validated against the draft", async () => {
  const s = await boot();
  try {
    const base = await drafted(s);
    assert.equal((await s.call(`${base}/review/feedback`, "POST", { author: "C", on: "FR-999", text: "x" })).status, 400);
    assert.equal((await s.call(`${base}/review/feedback`, "POST", { author: "C", on: "FR-001", text: "x" })).status, 201);
    assert.equal((await s.call(`${base}/comments`, "POST", { section: "zz", quote: "q", text: "t" })).status, 400);
    assert.equal((await s.call(`${base}/comments`, "POST", { section: "s3", quote: "q", text: "t" })).status, 201);
  } finally { s.close(); }
});

test("regression: a locked SRS cannot be changed through inputs, answers, template or transcript", async () => {
  const s = await boot();
  try {
    const base = await drafted(s);
    assert.equal((await s.call(`${base}/review/approve`, "POST")).data.locked, true);
    for (const [path, body] of [["inputs", { kind: "link", name: "x" }], ["clarify/answer", { id: "users", answer: "x" }], ["template", { icon: "⭐", coverName: "", style: "minimal" }], ["transcript", { id: null }]] as const)
      assert.equal((await s.call(`${base}/${path}`, "POST", body)).status, 400, path);
  } finally { s.close(); }
});

test("regression: concurrent requests on one project do not lose updates", async () => {
  const s = await boot();
  try {
    const sample = (await s.call("/api/sample")).data;
    const base = `/api/projects/${(await s.call("/api/projects", "POST", sample.project)).data.id}`;
    const qa = (await s.call(`${base}/clarify/start`, "POST")).data.qa as { id: string }[];
    await Promise.all(qa.map((q, i) => s.call(`${base}/clarify/answer`, "POST", { id: q.id, answer: `answer ${i}` })));
    const after = (await s.call(base)).data.qa as { answer?: string }[];
    assert.equal(after.filter((q) => q.answer).length, qa.length);
  } finally { s.close(); }
});

test("regression: an oversized body gets a 413 response, not a reset connection", async () => {
  const s = await boot();
  try {
    const r = await s.call("/api/projects", "POST", { name: "a", brief: "x".repeat(1_200_000), role: "r", industry: "i" });
    assert.equal(r.status, 413);
  } finally { s.close(); }
});
