/** HTTP API and static file server (no framework: node:http only). */
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve } from "node:path";

import { buildQuestions } from "../domain/clarifier.js";
import { toHtml, toMarkdown, type Meta } from "../domain/render.js";
import { SAMPLE_ANSWERS, SAMPLE_INPUTS, SAMPLE_PROJECT, SAMPLE_TRANSCRIPTS } from "../domain/sample.js";
import { runPipeline } from "../domain/srs.js";
import { STAGES, type InputKind, type Project, type Stage } from "../domain/types.js";
import * as V from "../domain/versions.js";
import type { AnthropicProvider } from "../llm/anthropic.js";
import { Store } from "./store.js";

const MAX_BODY = 1024 * 1024;
const MIME: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };

class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
const bad = (m: string) => new HttpError(400, m);

function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((ok, fail) => {
    const chunks: Buffer[] = []; let size = 0;
    let over = false; // keep draining (and discarding) the upload so the 413 response can be delivered instead of a reset connection
    req.on("data", (c: Buffer) => { size += c.length; if (over) return; if (size > MAX_BODY) { over = true; chunks.length = 0; fail(new HttpError(413, "body too large")); } else chunks.push(c); });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      if (!text) return ok({});
      try { const v = JSON.parse(text); if (typeof v !== "object" || v === null || Array.isArray(v)) throw 0; ok(v as Record<string, unknown>); } catch { fail(bad("body must be a JSON object")); }
    });
    req.on("error", fail);
  });
}

function str(o: Record<string, unknown>, k: string, min: number, max: number): string {
  const v = o[k];
  if (typeof v !== "string" || v.trim().length < min || v.length > max) throw bad(`${k} must be a string of ${min}–${max} characters`);
  return v.trim();
}

function metaOf(p: Project, label?: string): { srs: import("../domain/types.js").Srs; meta: Meta } {
  const v = label ? p.versions.find((x) => x.label === label) : V.currentVersion(p);
  if (!v) throw new HttpError(404, "no such version");
  return { srs: v.srs, meta: { version: v.label, date: v.date, author: "BA Team", template: p.template } };
}

export interface AppOptions { dataDir: string; webDir?: string; llm?: AnthropicProvider; }

export function createApp(opts: AppOptions): Server {
  const store = new Store(opts.dataDir);
  const webDir = resolve(opts.webDir ?? "dist/web");

  const project = (id: string): Project => { const p = store.get(id); if (!p) throw new HttpError(404, "project not found"); return p; };
  const json = (res: ServerResponse, status: number, data: unknown) => { res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(data)); };

  async function api(req: IncomingMessage, res: ServerResponse, path: string[], url: URL) {
    const m = req.method ?? "GET";
    if (m === "GET" && path[0] === "health") return json(res, 200, { ok: true, llm: !!opts.llm });
    if (m === "GET" && path[0] === "sample") return json(res, 200, { project: SAMPLE_PROJECT, inputs: SAMPLE_INPUTS, answers: SAMPLE_ANSWERS });
    if (m === "GET" && path[0] === "transcripts") return json(res, 200, SAMPLE_TRANSCRIPTS.map(({ facts: _f, ...t }) => t));
    if (path[0] !== "projects") throw new HttpError(404, "not found");

    if (path.length === 1) {
      if (m === "GET") return json(res, 200, store.list());
      if (m === "POST") {
        const b = await body(req);
        const p = V.newProject(store.newId(str(b, "name", 1, 80)), { name: str(b, "name", 1, 80), brief: str(b, "brief", 10, 2000), role: str(b, "role", 1, 60), industry: str(b, "industry", 1, 60) });
        store.save(p);
        return json(res, 201, p);
      }
    }
    // Parse the body BEFORE loading the project: load → modify → save must run without an await in between,
    // otherwise two concurrent requests both start from the same state and the second save erases the first.
    const pre = m === "POST" ? await body(req) : {};
    const p = project(path[1]);
    const act = path[2];
    const save = (status = 200) => { store.save(p); json(res, status, p); };

    if (m === "GET" && !act) return json(res, 200, p);

    if (m === "GET" && act === "export") {
      const { srs, meta } = metaOf(p, url.searchParams.get("version") ?? undefined);
      const fmt = url.searchParams.get("format") ?? "md";
      const base = `${p.name.replace(/[^A-Za-z0-9]+/g, "-")}-SRS-${meta.version}`;
      if (fmt === "md") { res.writeHead(200, { "content-type": "text/markdown; charset=utf-8", "content-disposition": `attachment; filename="${base}.md"` }); return void res.end(toMarkdown(srs, meta)); }
      if (fmt === "html") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return void res.end(toHtml(srs, meta)); }
      if (fmt === "doc") { res.writeHead(200, { "content-type": "application/msword", "content-disposition": `attachment; filename="${base}.doc"` }); return void res.end(toHtml(srs, meta, { word: true })); }
      throw bad("format must be md, html or doc");
    }
    if (m === "DELETE" && act === "inputs" && path[3]) {
      p.inputs = p.inputs.filter((i) => i.id !== path[3]);
      return save();
    }
    if (m !== "POST") throw new HttpError(405, "method not allowed");
    const b = pre;
    const frozen = ["inputs", "clarify", "transcript", "template"];
    if (p.locked && frozen.includes(act ?? "")) throw bad("the SRS is locked; raise a change request instead");
    const cur = V.currentVersion(p)?.srs;
    const reqId = (v: unknown): string => {
      const id = typeof v === "string" ? v.trim() : "";
      if (!cur || !V.requirementIds(cur).includes(id)) throw bad("`on` must be the ID of a requirement in the current draft, for example FR-003");
      return id;
    };

    switch (`${m} ${act}${path[3] ? "/" + path[3] : ""}`) {
      case "POST stage": {
        const s = b.stage as Stage;
        if (!STAGES.includes(s)) throw bad("unknown stage");
        if (p.locked && s !== "review" && s !== "draft") throw bad("the project is locked");
        p.stage = s; return save();
      }
      case "POST inputs": {
        if (b.sample === true) { p.inputs = SAMPLE_INPUTS.map((i) => ({ ...i })); return save(); }
        const kinds: InputKind[] = ["doc", "image", "video", "audio", "link"];
        if (!kinds.includes(b.kind as InputKind)) throw bad("kind must be doc, image, video, audio or link");
        if (p.inputs.length >= 20) throw bad("at most 20 inputs");
        p.inputs.push({ id: `in-${p.inputs.length + 1}-${Date.now().toString(36)}`, name: str(b, "name", 1, 200), kind: b.kind as InputKind, summary: typeof b.summary === "string" ? b.summary.slice(0, 2000) : "" });
        return save(201);
      }
      case "POST clarify/start": if (!p.qa.length) p.qa = buildQuestions(p.industry); p.stage = "clarify"; return save();
      case "POST clarify/answer": {
        const q = p.qa.find((x) => x.id === b.id);
        if (!q) throw bad("unknown question");
        if (b.skip === true) { q.skipped = true; q.answer = undefined; } else { q.answer = str(b, "answer", 1, 2000); q.skipped = false; }
        return save();
      }
      case "POST clarify/sample": p.qa = buildQuestions(p.industry).map((q) => ({ ...q, answer: SAMPLE_ANSWERS[q.id] })); return save();
      case "POST transcript": {
        if (b.id === null) delete p.transcriptId;
        else if (SAMPLE_TRANSCRIPTS.some((t) => t.id === b.id)) p.transcriptId = b.id as string;
        else throw bad("unknown transcript");
        p.stage = "template"; return save();
      }
      case "POST template": {
        const style = b.style as Project["template"]["style"];
        if (!["editorial", "corporate", "minimal"].includes(style)) throw bad("style must be editorial, corporate or minimal");
        p.template = { icon: str(b, "icon", 1, 8), coverName: typeof b.coverName === "string" ? b.coverName.slice(0, 80) : "", style };
        p.stage = "pipeline"; return save();
      }
      case "POST pipeline": {
        if (p.locked) throw bad("the project is locked");
        const { run, srs } = runPipeline(p);
        p.pipeline = run; V.addDraft(p, srs); p.feedback = []; p.reviewState = "none";
        return save();
      }
      case "POST review/start": p.reviewState = "published"; return save();
      case "POST review/advance": {
        const next = { none: "published", published: "reviewing", reviewing: "feedback", feedback: "feedback", approved: "approved" } as const;
        p.reviewState = next[p.reviewState];
        if (p.reviewState === "feedback" && !p.feedback.length) V.loadSampleFeedback(p);
        return save();
      }
      case "POST review/feedback": {
        if (p.locked) throw bad("the project is locked");
        p.feedback.push({ id: `fb-${p.feedback.length + 1}`, author: str(b, "author", 1, 80), on: reqId(b.on), text: str(b, "text", 1, 1000) });
        p.reviewState = "feedback"; return save(201);
      }
      case "POST review/apply": try { V.applyAllFeedback(p); p.reviewState = "reviewing"; return save(); } catch (e) { throw bad((e as Error).message); }
      case "POST review/approve": try { V.approve(p); return save(); } catch (e) { throw bad((e as Error).message); }
      case "POST change-requests": try { V.raiseChangeRequest(p, { title: str(b, "title", 1, 120), description: str(b, "description", 1, 1000), on: reqId(b.on) }); return save(201); } catch (e) { if (e instanceof HttpError) throw e; throw bad((e as Error).message); }
      case "POST change-requests/process": try { V.processChangeRequest(p, str(b, "id", 1, 20)); return save(); } catch (e) { throw bad((e as Error).message); }
      case "POST change-requests/approve": try { V.approveChangeRequest(p, str(b, "id", 1, 20)); return save(); } catch (e) { throw bad((e as Error).message); }
      case "POST comments": {
        const sec = str(b, "section", 1, 20); if (!cur?.sections.some((x) => x.id === sec)) throw bad("section must be one of " + (cur?.sections.map((x) => x.id).join(", ") ?? "none yet"));
        p.comments.push({ id: `c-${p.comments.length + 1}`, section: sec, quote: str(b, "quote", 1, 600), text: str(b, "text", 1, 1000) });
        return save(201);
      }
      case "POST comments/rewrite": {
        if (!opts.llm) throw new HttpError(501, "Rewriting needs ANTHROPIC_API_KEY on the server.");
        const text = await opts.llm.rewrite(str(b, "passage", 1, 2000), str(b, "instruction", 1, 400));
        return json(res, 200, { text });
      }
      default: throw new HttpError(404, "not found");
    }
  }

  function serveStatic(res: ServerResponse, pathname: string) {
    const rel = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, "");
    let file = join(webDir, rel || "index.html");
    if (!file.startsWith(webDir)) { res.writeHead(403); return void res.end("forbidden"); }
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(webDir, "index.html");
    if (!existsSync(file)) { res.writeHead(404); return void res.end("not built: run npm run build"); }
    res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
    res.end(readFileSync(file));
  }

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname.startsWith("/api/")) return await api(req, res, url.pathname.slice(5).split("/").filter(Boolean), url);
      if (req.method !== "GET") throw new HttpError(405, "method not allowed");
      serveStatic(res, url.pathname);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      res.headersSent || json(res, status, { error: status === 500 ? "internal error" : (e as Error).message });
    }
  });
}
