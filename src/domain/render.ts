/** Renders an SRS as Markdown, standalone HTML (print to PDF) or a Word-compatible .doc. */
import type { Srs, Template } from "./types.js";

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const mdCell = (s: string) => s.replace(/\|/g, "\\|");

export interface Meta { version: string; date: string; author: string; template: Template; }

export function toMarkdown(srs: Srs, meta: Meta): string {
  const out: string[] = [`# ${srs.title}`, "", `Version ${meta.version} · ${meta.date} · ${meta.author}`, `Confidence ${Math.round(srs.confidence * 100)}%`, ""];
  srs.sections.forEach((s, i) => {
    out.push(`## ${i + 1}. ${s.title}`, "");
    s.body.forEach((b) => out.push(b, ""));
    if (s.id === "s3" || s.id === "s4") {
      out.push("| ID | Requirement | Priority |", "|---|---|---|");
      (s.id === "s3" ? srs.functional : srs.nonFunctional).forEach((r) => out.push(`| ${r.id} | ${mdCell(r.text)}${r.note ? ` _(${mdCell(r.note)})_` : ""} | ${r.priority} |`));
      out.push("");
    }
    if (s.id === "s5") {
      out.push("| Layer | Recommendation | Rationale |", "|---|---|---|");
      srs.stack.forEach((r) => out.push(`| ${r.layer} | ${r.recommendation} | ${mdCell(r.rationale)} |`));
      out.push("");
    }
    if (s.id === "s6") {
      out.push("**Risks**", "");
      srs.risks.forEach((r) => out.push(`- ${r.id}: ${r.text} Mitigation: ${r.mitigation}`));
      out.push("", "**Open points**", "");
      srs.openPoints.forEach((o) => out.push(`- ${o}`));
      out.push("");
    }
    if (s.id === "s7") { srs.assumptions.forEach((a) => out.push(`- ${a}`)); out.push(""); }
  });
  return out.join("\n").replace(/\n{3,}/g, "\n\n");
}

function sectionHtml(srs: Srs): string {
  const reqTable = (rows: Srs["functional"]) =>
    `<table><thead><tr><th>ID</th><th>Requirement</th><th>Pri</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.id)}</td><td>${esc(r.text)}${r.note ? `<div class="note">${esc(r.note)}</div>` : ""}</td><td>${r.priority}</td></tr>`).join("")}</tbody></table>`;
  return srs.sections.map((s, i) => {
    let inner = s.body.map((b) => `<p>${esc(b)}</p>`).join("");
    if (s.id === "s3") inner += reqTable(srs.functional);
    if (s.id === "s4") inner += reqTable(srs.nonFunctional);
    if (s.id === "s5") inner += `<table><thead><tr><th>Layer</th><th>Recommendation</th><th>Rationale</th></tr></thead><tbody>${srs.stack.map((r) => `<tr><td>${esc(r.layer)}</td><td>${esc(r.recommendation)}</td><td>${esc(r.rationale)}</td></tr>`).join("")}</tbody></table>`;
    if (s.id === "s6") inner += `<h3>Risks</h3><ul>${srs.risks.map((r) => `<li><b>${esc(r.id)}</b> ${esc(r.text)} <i>Mitigation: ${esc(r.mitigation)}</i></li>`).join("")}</ul><h3>Open points</h3><ul>${srs.openPoints.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>`;
    if (s.id === "s7") inner = `<ul>${s.body.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>`;
    return `<section id="${s.id}"><h2><span class="n">${String(i + 1).padStart(2, "0")}</span> ${esc(s.title)}</h2>${inner}</section>`;
  }).join("");
}

const CSS = `body{font-family:Georgia,'Times New Roman',serif;color:#1c2330;max-width:860px;margin:32px auto;padding:0 24px;line-height:1.55}
.cover{min-height:420px;border-bottom:1px solid #ddd;padding:48px 0 32px;page-break-after:always}
.cover .kicker{font:600 10px/1.4 Arial,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#6b7684}
.cover .icon{font-size:44px;margin:18px 0 6px}.cover h1{font-size:40px;margin:0 0 6px}.cover .sub{color:#6b7684}
.cover.corporate{border-left:8px solid #1f3354;padding-left:28px}.cover.minimal{text-align:center}.cover.minimal h1{font-size:30px}
.meta{margin-top:28px;font:13px Arial,sans-serif;color:#44505f}.meta div{margin:3px 0}
h2{font-size:22px;border-bottom:1px solid #e3e6ea;padding-bottom:6px;margin-top:34px}.n{font:600 11px Arial,sans-serif;color:#0f7b5f;margin-right:8px}
table{border-collapse:collapse;width:100%;font:13px Arial,sans-serif;margin:12px 0}th,td{border-bottom:1px solid #e3e6ea;padding:7px 8px;text-align:left;vertical-align:top}th{font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:#6b7684}
.note{font-size:12px;color:#9a5b00;margin-top:3px}h3{font:600 14px Arial,sans-serif;margin:18px 0 6px}
@media print{body{margin:0;max-width:none}}`;

export function toHtml(srs: Srs, meta: Meta, opts: { word?: boolean } = {}): string {
  const name = meta.template.coverName || srs.projectName;
  const head = opts.word ? `<meta charset="utf-8"><xml><w:WordDocument><w:View>Print</w:View></w:WordDocument></xml>` : `<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`;
  return `<!doctype html><html${opts.word ? ' xmlns:w="urn:schemas-microsoft-com:office:word"' : ""}><head>${head}<title>${esc(srs.title)}</title><style>${CSS}</style></head><body>
<div class="cover ${meta.template.style}"><div class="kicker">Software Requirements Specification</div><div class="icon">${esc(meta.template.icon)}</div><h1>${esc(name)}</h1><div class="sub">${esc(srs.industry)}</div>
<div class="meta"><div>Version · ${esc(meta.version)}</div><div>Date · ${esc(meta.date)}</div><div>Author · ${esc(meta.author)}</div><div>Confidence · ${Math.round(srs.confidence * 100)}%</div></div></div>${sectionHtml(srs)}</body></html>`;
}
