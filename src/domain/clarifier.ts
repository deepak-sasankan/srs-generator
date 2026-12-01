/**
 * Clarifier agent: decides which questions to ask. Questions come from an industry pack so the
 * agent is deterministic and testable; each one records which SRS section it feeds ("why").
 */
import type { QA } from "./types.js";

interface Q { id: string; topic: string; question: string; why: string; }

const ECOMMERCE: Q[] = [
  { id: "users", topic: "Target users", question: "Who are the primary users of this product? Describe them briefly — role, context, and the main thing they need to accomplish.", why: "Maps to Section 2.2 User Classes. Defines who the system is built for and their primary goals." },
  { id: "scale", topic: "Scale & timeline", question: "What's your MVP timeline, budget range, and team size? Any hard launch date we should work toward?", why: "Maps to Section 5 Tech Stack and Section 6 Risks. Budget and team size decide what can ship by the launch date." },
  { id: "payments", topic: "Payments", question: "What payment methods must be supported at launch? Any specific payment provider preference?", why: "Maps to FR-003. Payment infrastructure determines 3rd-party integrations and PCI compliance scope." },
  { id: "logistics", topic: "Logistics", question: "How will order fulfilment and shipping be handled? Is there a preferred logistics partner?", why: "Maps to FR-004. Logistics API determines integration complexity and tracking feature scope." },
  { id: "payouts", topic: "Seller payouts", question: "How and when should sellers receive payouts after a completed order?", why: "Maps to FR-005. Payout timing drives settlement design, reconciliation and KYC requirements." },
  { id: "localisation", topic: "Localisation", question: "Which languages will the platform support at launch? Are there plans to expand?", why: "Maps to FR-008. Language scope impacts front-end architecture and content strategy from day 1." },
];

const GENERIC: Q[] = [
  { id: "users", topic: "Target users", question: "Who are the primary users of this product, and what must each of them be able to accomplish?", why: "Maps to Section 2.2 User Classes." },
  { id: "scale", topic: "Scale & timeline", question: "What are the timeline, budget range and team size? Is there a hard launch date?", why: "Maps to Section 5 Tech Stack and Section 6 Risks." },
  { id: "integrations", topic: "Integrations", question: "Which existing systems or third-party services must this product integrate with?", why: "Maps to the integration requirements and the tech stack." },
  { id: "data", topic: "Data & security", question: "What sensitive data will the system hold, and are there compliance rules (privacy, audit, data residency)?", why: "Maps to Section 4 Non-functional Requirements and Section 6 Risks." },
  { id: "localisation", topic: "Localisation", question: "Which languages and regions must be supported at launch? Are there plans to expand?", why: "Maps to localisation requirements." },
  { id: "success", topic: "Success measures", question: "How will you know the product is working? Name the two or three numbers that matter.", why: "Maps to Section 1 Introduction (objectives) and acceptance criteria." },
];

export function isEcommerce(industry: string): boolean {
  return /e-?commerce|marketplace|retail/i.test(industry);
}

export function buildQuestions(industry: string): QA[] {
  return (isEcommerce(industry) ? ECOMMERCE : GENERIC).map((q) => ({ ...q }));
}

export function answeredCount(qa: QA[]): number {
  return qa.filter((q) => q.answer && q.answer.trim()).length;
}

/**
 * Confidence in the project model, 0..1. Inputs add up to 15 points, answered questions up to
 * 30 and a call transcript 6. It exists to show how complete the context is, not to predict quality.
 */
export function confidence(inputs: number, qa: QA[], hasTranscript: boolean): number {
  const asked = Math.max(qa.length, 1);
  const base = 0.4 + Math.min(0.15, inputs * 0.05) + (answeredCount(qa) / asked) * 0.3 + (hasTranscript ? 0.06 : 0);
  return Math.min(0.97, Math.round(base * 100) / 100);
}

export const CONFIDENCE_THRESHOLD = 0.85;
