/**
 * The five agents: Intake, Clarifier, Tech Validator, Risk/Gap and Drafter.
 * They are deterministic, rule-based functions over the project context, so the same project
 * always yields the same SRS. An optional LLM provider (src/llm) can improve the narrative text.
 */
import { CONFIDENCE_THRESHOLD, confidence, isEcommerce } from "./clarifier.js";
import { SAMPLE_TRANSCRIPTS } from "./sample.js";
import type { PipelineLine, PipelineRun, Project, Req, Risk, Srs, StackRow } from "./types.js";

// ---------------------------------------------------------------- context

export interface Context { brief: string; facts: string[]; answers: Record<string, string>; corpus: string; }

export function buildContext(p: Project): Context {
  const t = SAMPLE_TRANSCRIPTS.find((x) => x.id === p.transcriptId);
  const answers: Record<string, string> = {};
  for (const q of p.qa) if (q.answer?.trim()) answers[q.id] = q.answer.trim();
  const facts = [
    ...p.brief.split(/(?<=[.!?])\s+/).filter(Boolean),
    ...p.inputs.map((i) => i.summary),
    ...Object.values(answers),
    ...(t ? [t.quote, ...t.facts] : []),
  ];
  return { brief: p.brief, facts, answers, corpus: facts.join("\n") };
}

/** Number of distinct data points the intake agent extracted (sentences across all sources). */
export function countDataPoints(ctx: Context): number {
  return ctx.facts.flatMap((f) => f.split(/(?<=[.!?])\s+|\s+·\s+/)).filter((s) => s.trim().length > 3).length;
}

const num = (s: string) => Number(s.replace(/,/g, ""));

export interface Facts {
  months?: number; devs?: number; budget?: string; commissionPct?: number; guestLimit?: number;
  payoutDays?: number; launchLanguages: string[]; phase2Languages: string[];
  razorpay: boolean; stripe: boolean; shiprocket: boolean; upi: boolean; kyc: boolean; cod: boolean;
}

export function extractFacts(ctx: Context): Facts {
  const c = ctx.corpus;
  const m = (re: RegExp) => c.match(re);
  const langs = (s: string) => ["English", "Hindi", "Tamil", "Kannada", "Telugu", "Malayalam", "Marathi", "Bengali"].filter((l) => new RegExp(l, "i").test(s));
  const loc = ctx.answers.localisation ?? "";
  // The sentence that mentions "Phase 2" (and anything after it) lists Phase 2 languages.
  const cut = loc.search(/[^.]*phase\s*2/i);
  const launchPart = cut < 0 ? loc : loc.slice(0, cut);
  // Speculative mentions ("potentially Kannada too") are not requirements yet.
  const phase2Part = cut < 0 ? "" : loc.slice(cut).replace(/(potentially|possibly|maybe|perhaps)[^.]*/i, "");
  // timeline, team and budget are read from the "scale" answer first: the wider corpus may mention
  // unrelated numbers ("3 months of order history", "supports 3 devices").
  const scale = ctx.answers.scale ?? "";
  const ms = (re: RegExp) => scale.match(re) ?? c.match(re);
  const budget = ms(/(₹|\$|€|£|AED|USD|INR)\s?([\d.,]+)\s?(k|lakh|lakhs|crore|m|million)?\s?(?:[–-]|to)\s?([\d.,]+)\s?(k|lakh|lakhs|crore|m|million)?/i);
  return {
    months: ms(/\((\d+)\s*months?\)/i) ? num(ms(/\((\d+)\s*months?\)/i)![1]) : ms(/\b(\d+)\s*[- ]?months?\b/i) ? num(ms(/\b(\d+)\s*[- ]?months?\b/i)![1]) : undefined,
    devs: ms(/\b(\d+)\s*(?:devs?|developers?|engineers?)\b/i) ? num(ms(/\b(\d+)\s*(?:devs?|developers?|engineers?)\b/i)![1]) : undefined,
    budget: budget ? `${budget[1]}${budget[2]}${budget[3] ? " " + budget[3].toLowerCase() : ""}–${budget[4]}${budget[5] ? " " + budget[5].toLowerCase() : budget[3] ? " " + budget[3].toLowerCase() : ""}`.replace(/^([A-Z]{3})/, "$1 ") : undefined,
    commissionPct: m(/(\d+(?:\.\d+)?)%\s*(?:platform\s*)?commission|commission\s*(?:is|of)\s*(\d+(?:\.\d+)?)%/i)
      ? num((m(/(\d+(?:\.\d+)?)%\s*(?:platform\s*)?commission|commission\s*(?:is|of)\s*(\d+(?:\.\d+)?)%/i)!.slice(1).find(Boolean))!) : undefined,
    guestLimit: m(/guest checkout[^.]*₹\s?([\d,]+)/i) ? num(m(/guest checkout[^.]*₹\s?([\d,]+)/i)![1]) : undefined,
    payoutDays: m(/T\+(\d+)/i) ? num(m(/T\+(\d+)/i)![1]) : undefined,
    launchLanguages: langs(launchPart),
    phase2Languages: langs(phase2Part),
    razorpay: /razorpay/i.test(c), stripe: /stripe/i.test(c), shiprocket: /shiprocket/i.test(c),
    upi: /\bUPI\b/i.test(c), kyc: /\bKYC\b/i.test(c), cod: /cash-on-delivery|\bCOD\b/i.test(c),
  };
}

// ---------------------------------------------------------------- tech validator

export function recommendStack(p: Project, f: Facts): StackRow[] {
  const mobileFirst = /mobile|pwa|tier\s*2|tier\s*3/i.test(buildContext(p).corpus);
  const small = (f.devs ?? 5) <= 6;
  const rows: StackRow[] = [
    { layer: "Frontend", recommendation: mobileFirst ? "Next.js 14 (PWA)" : "Next.js 14", rationale: mobileFirst ? "SSR for SEO, mobile-first" : "SSR for SEO and fast first paint" },
    { layer: "Backend", recommendation: small ? "Node.js + Express" : "Node.js + NestJS", rationale: small ? "Rapid dev, payments ecosystem" : "Module boundaries for a larger team" },
    { layer: "Database", recommendation: "PostgreSQL + Redis", rationale: "ACID compliance; session cache" },
  ];
  if (f.razorpay || f.upi) rows.push({ layer: "Payments", recommendation: "Razorpay", rationale: "Best UPI coverage, T+2 settlement" });
  else if (f.stripe) rows.push({ layer: "Payments", recommendation: "Stripe", rationale: "Global cards, strong API" });
  if (f.shiprocket) rows.push({ layer: "Logistics", recommendation: "Shiprocket API", rationale: "Multi-courier, COD, webhooks" });
  rows.push({ layer: "Infra", recommendation: small ? "Vercel + Supabase" : "AWS (ECS + RDS)", rationale: small ? "Zero-DevOps, auto-scaling" : "Control over scaling and networking" });
  return rows;
}

// ---------------------------------------------------------------- risk / gap

interface Gap { text: string; resolvedBy: RegExp; }
const ECOMMERCE_GAPS: Gap[] = [
  { text: "Returns, refunds and cancellation policy is not specified.", resolvedBy: /refund|return policy|cancell/i },
  { text: "International shipping scope (customs, duties, currencies) is not defined.", resolvedBy: /customs|duties|multi-?currency|international shipping/i },
  { text: "Dispute resolution between buyers and sellers is not defined.", resolvedBy: /dispute|arbitration/i },
];
const GENERIC_GAPS: Gap[] = [
  { text: "Acceptance criteria are not stated for the main user flows.", resolvedBy: /acceptance criteria/i },
  { text: "Data retention and deletion rules are not defined.", resolvedBy: /retention|deletion/i },
];

export function findOpenPoints(p: Project, ctx: Context): string[] {
  const gaps = isEcommerce(p.industry) ? ECOMMERCE_GAPS : GENERIC_GAPS;
  const skipped = p.qa.filter((q) => !q.answer?.trim()).map((q) => `No answer was given to "${q.topic}"; the related requirements use defaults.`);
  return [...gaps.filter((g) => !g.resolvedBy.test(ctx.corpus)).map((g) => g.text), ...skipped];
}

export function findRisks(p: Project, f: Facts, frCount: number): Risk[] {
  const risks: Risk[] = [];
  if (f.months !== undefined && f.devs !== undefined && frCount / Math.max(f.devs, 1) > 3 && f.months <= 6) {
    risks.push({ id: "RK-1", text: `${frCount} functional requirements in ${f.months} months with ${f.devs} developers is tight.`, mitigation: "Cut the MVP to the high-priority requirements and schedule the rest for Phase 2." });
  }
  if (f.kyc || f.razorpay || f.upi) {
    risks.push({ id: `RK-${risks.length + 1}`, text: "Seller KYC and payment data bring privacy and payment-regulation obligations (India DPDP Act, RBI rules).", mitigation: "Use the payment provider's hosted flows, store only tokens and reference IDs, and get a compliance review before launch." });
  }
  if (!f.months) risks.push({ id: `RK-${risks.length + 1}`, text: "No delivery timeline was provided, so the plan cannot be checked against scope.", mitigation: "Agree a launch date and revisit the priorities." });
  return risks;
}

// ---------------------------------------------------------------- drafter

export function draftRequirements(p: Project, f: Facts): { functional: Req[]; nonFunctional: Req[] } {
  const L = f.launchLanguages.length ? f.launchLanguages.join(" and ") : "English";
  const P2 = f.phase2Languages.length ? f.phase2Languages.join(" and ") : "additional languages";
  const rows: [string, Req["priority"], string?][] = isEcommerce(p.industry)
    ? [
        [f.guestLimit ? `Buyers shall check out as guests for orders ≤ ₹${f.guestLimit.toLocaleString("en-IN")} without account creation.` : "Buyers shall be able to register, sign in and check out.", "H"],
        [f.kyc ? "Seller onboarding shall include admin-verified KYC before activation." : "Seller onboarding shall include identity details and admin approval before activation.", "H"],
        [`System shall support ${f.upi ? "UPI, " : ""}credit/debit card${/wallet/i.test(p.qa.find((q) => q.id === "payments")?.answer ?? "") ? ", wallet" : ""} payments${f.razorpay ? " via Razorpay" : ""}.`, "H"],
        [f.shiprocket ? "System shall integrate with Shiprocket for logistics with automatic tracking." : "System shall integrate with a courier aggregator for shipping labels and tracking.", "H"],
        [f.payoutDays !== undefined ? `Seller payouts shall be released on T+${f.payoutDays} after confirmed delivery.` : "Seller payouts shall be released after confirmed delivery on a schedule set by the administrator.", "M"],
        [f.commissionPct !== undefined ? `${f.commissionPct}% platform commission shall be deducted from each completed order.` : "A configurable platform commission shall be deducted from each completed order.", "H"],
        ["Sellers shall manage listings, pricing, images, and stock via artisan storefronts.", "H"],
        [`Platform shall operate in ${L} at launch; ${P2} in Phase 2.`, "M"],
        ["Buyers shall search and filter products by category, price, material and seller location.", "H"],
        ["Buyers shall receive order and shipment status updates by SMS and email.", "M"],
        ["Buyers shall be able to save products to a wishlist and review purchased products.", "L"],
        ["Administrators shall review, approve or suspend sellers and listings.", "H"],
        ["Administrators shall view orders, commissions and payouts in a reconciliation report.", "M"],
        [`Platform shall support adding ${P2} through translation files without code changes.`, "L"],
      ]
    : [
        ["Users shall register, sign in and manage their profile.", "H"],
        ["Administrators shall manage users and roles.", "H"],
        ["System shall record an audit trail of changes to important data.", "M"],
        ["System shall send notifications for key events by email.", "M"],
        ["Users shall search and filter the main records.", "H"],
        ["Users shall export data as CSV or PDF.", "L"],
      ];
  const functional = rows.map(([text, priority], i) => ({ id: `FR-${String(i + 1).padStart(3, "0")}`, text, priority }));
  const nonFunctional: Req[] = [
    { id: "NFR-001", text: "Pages shall reach Largest Contentful Paint under 2.5 s on a mid-range phone over 4G.", priority: "H" },
    { id: "NFR-002", text: "The system shall handle 500 concurrent users with 95th-percentile API latency under 400 ms.", priority: "H" },
    { id: "NFR-003", text: "The system shall target 99.5% monthly availability, excluding planned maintenance.", priority: "M" },
    { id: "NFR-004", text: "All traffic shall use TLS 1.2 or later; secrets shall never be stored in the code repository.", priority: "H" },
    { id: "NFR-005", text: "Personal and payment-related data shall be stored in line with applicable privacy law; payment card data shall not touch the platform's servers.", priority: "H" },
    { id: "NFR-006", text: "The user interface shall meet WCAG 2.1 AA for contrast, keyboard use and labels.", priority: "M" },
    { id: "NFR-007", text: "Daily database backups shall be kept for 14 days; recovery shall be tested before launch.", priority: "M" },
    { id: "NFR-008", text: "Every requirement shall be traceable to a test case in the QA plan.", priority: "L" },
  ];
  return { functional, nonFunctional };
}

export function draftSrs(p: Project): Srs {
  const ctx = buildContext(p);
  const f = extractFacts(ctx);
  const { functional, nonFunctional } = draftRequirements(p, f);
  const stack = recommendStack(p, f);
  const risks = findRisks(p, f, functional.length);
  const openPoints = findOpenPoints(p, ctx);
  const t = SAMPLE_TRANSCRIPTS.find((x) => x.id === p.transcriptId);
  const conf = confidence(p.inputs.length, p.qa, !!t);
  const assumptions = [
    f.months ? `The MVP is delivered within ${f.months} months${f.devs ? ` by ${f.devs} developer${f.devs === 1 ? "" : "s"}` : ""}.` : "The delivery timeline will be agreed before build starts.",
    "Third-party providers (payments, logistics, SMS and email) are available through their public APIs.",
    "The client provides brand assets, legal text and seller policies before the content freeze.",
    "Requirements marked Low priority can move to a later phase without affecting launch.",
  ];
  const users = ctx.answers.users ?? "the users described in the project brief";
  const sections = [
    { id: "s1", title: "Introduction", body: [
      `This document specifies the software requirements for ${p.name}: ${p.brief}`,
      `It is written for the client, the delivery team and testers, and follows the structure of IEEE 830. The industry is ${p.industry}; the document was prepared by a ${p.role}.`,
    ] },
    { id: "s2", title: "Overall Description", body: [
      `Primary users: ${users}`,
      `Sources: ${p.inputs.length} client input${p.inputs.length === 1 ? "" : "s"}${t ? ", the call \"" + t.title + "\"" : ""} and ${p.qa.filter((q) => q.answer).length} clarifying answers.`,
      ...(f.budget ? [`Constraints: budget ${f.budget}${f.months ? `, ${f.months}-month MVP` : ""}${f.devs ? `, ${f.devs} developers` : ""}.`] : []),
    ] },
    { id: "s3", title: "Functional Requirements", body: [] },
    { id: "s4", title: "Non-functional Requirements", body: [] },
    { id: "s5", title: "Recommended Tech Stack", body: [] },
    { id: "s6", title: "Risks & Open Points", body: [] },
    { id: "s7", title: "Assumptions", body: assumptions },
  ];
  return { title: `${p.name} — Software Requirements Specification`, projectName: p.name, industry: p.industry, confidence: conf, sections, functional, nonFunctional, stack, risks, openPoints, assumptions };
}

// ---------------------------------------------------------------- pipeline log

const clock = (base: number, s: number) => {
  const d = new Date(base + s * 1000);
  return d.toISOString().slice(11, 19);
};

export function runPipeline(p: Project, now = Date.now()): { run: PipelineRun; srs: Srs } {
  const t0 = Date.now();
  const ctx = buildContext(p);
  const f = extractFacts(ctx);
  const startConf = confidence(p.inputs.length, [], false);
  const srs = draftSrs(p);
  const lines: PipelineLine[] = [];
  let s = 0;
  const log = (agent: PipelineLine["agent"], text: string) => lines.push({ agent, at: clock(now, s++), text });
  log("pipeline", "Initializing pipeline…");
  log("intake", p.transcriptId ? "Parsing discovery transcript…" : "Parsing project inputs…");
  log("intake", `Extracting ${countDataPoints(ctx)} distinct data points`);
  log("intake", "Building unified project model");
  log("intake", "Structuring entities · roles · flows");
  log("clarifier", "Measuring input confidence…");
  log("clarifier", `Initial confidence: ${Math.round(startConf * 100)}%`);
  const ans = p.qa.filter((q) => q.answer).length;
  log("clarifier", `Resolving ${ans} clarifying answer${ans === 1 ? "" : "s"} into the model`);
  const done = confidence(p.inputs.length, p.qa, !!p.transcriptId);
  log("clarifier", `Confidence: ${Math.round(startConf * 100)}% → ${Math.round(done * 100)}% ${done >= CONFIDENCE_THRESHOLD ? "✓ threshold met" : `✗ below the ${Math.round(CONFIDENCE_THRESHOLD * 100)}% threshold`}`);
  log("tech", "Evaluating stack options…");
  log("tech", `Matching to scale · team skill · budget${f.budget ? ` (${f.budget})` : ""}`);
  log("tech", `Recommendation: ${srs.stack.map((r) => r.recommendation.replace(/ \(.*/, "")).slice(0, 3).join(" + ")}`);
  log("risk", "Running gap analysis…");
  log("risk", `${srs.openPoints.length} open point${srs.openPoints.length === 1 ? "" : "s"} flagged · ${srs.risks.length} risk${srs.risks.length === 1 ? "" : "s"} identified`);
  log("drafter", "Writing SRS sections 1 → 7…");
  log("drafter", `Formatting tables and requirements… ${srs.functional.length} functional, ${srs.nonFunctional.length} non-functional`);
  log("drafter", `Draft complete · ${Math.round(srs.confidence * 100)}% confidence ✓`);
  return { run: { lines, confidence: srs.confidence, startConfidence: startConf, ms: Date.now() - t0 }, srs };
}
