/** Project lifecycle: creation, feedback application, versioning, locking and change requests. */
import { SAMPLE_FEEDBACK } from "./sample.js";
import type { ChangeRequest, Feedback, Project, Srs, Version } from "./types.js";

export const DEFAULT_TEMPLATE = { icon: "⭐", coverName: "", style: "editorial" as const };

export function newProject(id: string, input: { name: string; brief: string; role: string; industry: string }, now = new Date()): Project {
  return {
    id, name: input.name.trim(), brief: input.brief.trim(), role: input.role, industry: input.industry,
    createdAt: now.toISOString(), stage: "inputs", inputs: [], qa: [], template: { ...DEFAULT_TEMPLATE },
    versions: [], feedback: [], reviewState: "none", locked: false, changeRequests: [], comments: [],
  };
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const fmtDate = (d: Date) => d.toISOString().slice(0, 10);

export function currentVersion(p: Project): Version | undefined {
  return p.versions[p.versions.length - 1];
}

// ---------------------------------------------------------------- applying feedback

const joinList = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

export const LANGUAGES = ["English", "Hindi", "Tamil", "Kannada", "Telugu", "Malayalam", "Marathi", "Bengali", "Gujarati", "Punjabi", "Urdu", "Odia", "Assamese", "Arabic", "French", "German", "Spanish", "Portuguese", "Italian", "Chinese", "Japanese", "Korean", "Russian", "Indonesian", "Thai", "Vietnamese"];

export function requirementIds(srs: Srs): string[] { return [...srs.functional, ...srs.nonFunctional].map((r) => r.id); }

function addLanguage(text: string, lang: string): string {
  const extend = (list: string) => {
    const items = list.split(/,\s*|\s+and\s+/);
    return items.some((i) => i.toLowerCase() === lang.toLowerCase()) ? list : joinList([...items, lang]);
  };
  return text
    .replace(/; (.+?) in Phase 2\./, (_m, list: string) => `; ${extend(list)} in Phase 2.`)
    .replace(/adding (.+?) through/, (_m, list: string) => `adding ${extend(list)} through`);
}

/** Applies a piece of feedback to a copy of the SRS using fixed patterns; anything else becomes a note. */
export function applyFeedback(srs: Srs, feedback: Feedback[]): Srs {
  const next = clone(srs);
  for (const fb of feedback) {
    const target = next.functional.find((r) => r.id === fb.on) ?? next.nonFunctional.find((r) => r.id === fb.on);
    let handled = false;
    const incentive = fb.text.match(/(\d+(?:\.\d+)?)\s*%[^.]*?first\s+(\d+)\s+sellers/i);
    if (incentive && target) {
      target.text = target.text.replace(/\.$/, "") + `; ${incentive[1]}% for the first ${incentive[2]} sellers as a launch incentive.`;
      handled = true;
    }
    const lang = fb.text.match(/add\s+(\w+)\s+to\s+(?:the\s+)?phase\s*2/i);
    const known = lang ? LANGUAGES.find((l) => l.toLowerCase() === lang[1].toLowerCase()) : undefined;
    if (known) {
      let changed = false;
      for (const r of next.functional) { const t = addLanguage(r.text, known); if (t !== r.text) { r.text = t; changed = true; } }
      if (changed) handled = true; // "add Tamil to Phase 2" when Tamil is already listed or no Phase 2 line exists changes nothing
    }
    if (!handled && target) target.note = `Client note: ${fb.text}`;
    // Never drop feedback silently: if nothing could be applied automatically, surface it as an open point.
    else if (!handled) next.openPoints.push(`Feedback from ${fb.author} on ${fb.on} needs manual handling: ${fb.text}`);
    fb.applied = true;
  }
  return next;
}

// ---------------------------------------------------------------- review loop

export function loadSampleFeedback(p: Project): void {
  if (p.feedback.length) return;
  p.feedback = SAMPLE_FEEDBACK.map((f, i) => ({ id: `fb-${i + 1}`, ...f }));
}

export function addDraft(p: Project, srs: Srs, now = new Date()): void {
  p.versions = [{ label: "v0.1", date: fmtDate(now), note: "AI-generated initial draft", srs, locked: false }];
  p.stage = "draft";
}

export function applyAllFeedback(p: Project, now = new Date()): Version {
  if (p.locked) throw new Error("the SRS is locked; raise a change request instead");
  const base = currentVersion(p);
  if (!base) throw new Error("there is no draft yet");
  const pending = p.feedback.filter((f) => !f.applied);
  if (!pending.length) throw new Error("there is no unapplied feedback");
  const srs = applyFeedback(base.srs, pending);
  const note = pending.some((f) => /commission/i.test(f.text)) && pending.some((f) => /phase\s*2/i.test(f.text))
    ? "Commission rate & language updates" : `${pending.length} feedback item${pending.length === 1 ? "" : "s"} applied`;
  const v: Version = { label: `v0.${p.versions.length + 1}`, date: fmtDate(now), note, srs, locked: false };
  p.versions.push(v);
  return v;
}

export function approve(p: Project, now = new Date()): Version {
  const base = currentVersion(p);
  if (!base) throw new Error("there is no draft to approve");
  if (p.locked) throw new Error("already locked");
  if (p.feedback.some((f) => !f.applied)) throw new Error("apply the open feedback before approving");
  const v: Version = { label: "v1.0", date: fmtDate(now), note: "Baseline · read-only", srs: clone(base.srs), locked: true };
  p.versions.push(v);
  p.locked = true;
  p.reviewState = "approved";
  p.stage = "review";
  return v;
}

// ---------------------------------------------------------------- change requests

export function raiseChangeRequest(p: Project, input: { title: string; description: string; on: string }): ChangeRequest {
  if (!p.locked) throw new Error("change requests apply only after the SRS is locked");
  const id = `CR-${String(p.changeRequests.length + 1).padStart(3, "0")}`;
  const cr: ChangeRequest = { id, title: input.title, description: input.description, flaggedIn: input.on, status: "flagged" };
  p.changeRequests.push(cr);
  return cr;
}

export function processChangeRequest(p: Project, id: string, now = new Date()): Version {
  const cr = p.changeRequests.find((c) => c.id === id);
  if (!cr) throw new Error("unknown change request");
  if (cr.status !== "flagged") throw new Error(`change request is ${cr.status}`);
  const base = currentVersion(p)!;
  const srs = applyFeedback(base.srs, [{ id: cr.id, author: "Change request", on: cr.flaggedIn, text: cr.description }]);
  const minor = p.versions.filter((v) => /^v1\.\d+$/.test(v.label)).length;
  const v: Version = { label: `v1.${minor}`, date: fmtDate(now), note: `${cr.id}: ${cr.title}`, srs, locked: false };
  p.versions.push(v);
  cr.status = "processed";
  cr.version = v.label;
  return v;
}

export function approveChangeRequest(p: Project, id: string): Version {
  const cr = p.changeRequests.find((c) => c.id === id);
  if (!cr || cr.status !== "processed") throw new Error("change request has not been processed");
  const v = p.versions.find((x) => x.label === cr.version)!;
  v.locked = true;
  v.note = `${cr.id}: ${cr.title} · baseline`;
  cr.status = "approved";
  return v;
}
