/**
 * Dummy data for the KaariKala walkthrough. KaariKala is a fictional multi-vendor marketplace
 * for Indian artisans; every person, organisation and figure below is invented for demonstration
 * and tests. The values mirror the product walkthrough shown on the portfolio.
 */
import type { IngestedInput, Transcript } from "./types.js";

export const SAMPLE_PROJECT = {
  name: "KaariKala",
  brief:
    "A multi-vendor marketplace for Indian artisans to sell handmade crafts domestically and internationally, with UPI payments and Shiprocket-integrated logistics.",
  role: "Business Analyst",
  industry: "E-commerce",
};

export const SAMPLE_INPUTS: IngestedInput[] = [
  { id: "in-1", name: "KaariKala-client-brief.pdf", kind: "doc",
    summary: "Client brief: Etsy-style marketplace for Indian artisans first. Sellers upload listings; buyers can check out as guests for small orders. Platform takes a commission on every completed order." },
  { id: "in-2", name: "seller-onboarding-wireframes.png", kind: "image",
    summary: "Wireframes for seller onboarding: identity details, bank account, KYC document upload and an admin verification step before the storefront goes live." },
  { id: "in-3", name: "competitor-links.txt", kind: "link",
    summary: "Three competitor marketplaces reviewed. Common pattern: storefront per seller, multi-courier shipping, regional languages and cash-on-delivery for orders within India." },
];

export const SAMPLE_ANSWERS: Record<string, string> = {
  users: "Indian artisans from Tier 2/3 cities who want to sell handmade crafts online, and buyers seeking authentic craftsmanship.",
  scale: "MVP by Diwali 2026 (6 months) · ₹35–45 lakh · team of 6 (4 devs + 1 designer + PM).",
  payments: "UPI is mandatory, plus credit/debit card and wallets. Razorpay preferred for Indian compliance.",
  logistics: "Shiprocket for multi-courier support. Need automatic tracking updates sent to buyers via SMS and email.",
  payouts: "T+7 payout cycle after delivery confirmation. Admin-verified KYC required before first payout.",
  localisation: "English and Hindi at launch. Tamil in Phase 2 — potentially Kannada too based on seller demand.",
};

export const SAMPLE_TRANSCRIPTS: Transcript[] = [
  { id: "tr-1", title: "KaariKala · Discovery Kickoff", client: "KaariKala", date: "2026-04-18", durationMin: 47, participants: 3,
    speaker: "Arjun Mehta", org: "KaariKala", match: 87,
    quote: "We want to build an Etsy-style marketplace but built for Indian artisans first — UPI, multi-language, local shipping.",
    facts: [
      "Guest checkout must work for orders up to ₹2,000 without creating an account.",
      "Platform commission is 10% of each completed order.",
      "Seller onboarding must include admin-verified KYC before activation.",
      "Sellers manage listings, pricing, images and stock through their own storefront.",
    ] },
  { id: "tr-2", title: "Orion · B2B SaaS Discovery", client: "Orion Labs", date: "2026-04-14", durationMin: 38, participants: 2,
    speaker: "Maya Chen", org: "Orion Labs", match: 72,
    quote: "A finance-team copilot that reads invoices, chases approvals, and closes the books 5× faster.",
    facts: ["Invoices arrive as PDF attachments.", "Approvals require two reviewers above a threshold."] },
  { id: "tr-3", title: "FitTrack · Mobile App Scoping", client: "FitTrack", date: "2026-04-11", durationMin: 52, participants: 3,
    speaker: "Vikram Rao", org: "FitTrack", match: 64,
    quote: "Strava for strength training — track lifts, compare with friends, AI-coached form check.",
    facts: ["Mobile-first; iOS before Android.", "Friends feed with weekly leaderboards."] },
  { id: "tr-4", title: "MediLog · Clinic EHR Kickoff", client: "MediLog Clinics", date: "2026-04-09", durationMin: 41, participants: 3,
    speaker: "Dr. Ananya Iyer", org: "MediLog Clinics", match: 83,
    quote: "A lightweight EHR for small clinics in India — appointments, patient records, e-prescriptions.",
    facts: ["Doctors need e-prescriptions with a printable PDF.", "Patient records must stay inside India."] },
  { id: "tr-5", title: "Zenith · Driver App Discovery", client: "Zenith Logistics", date: "2026-04-07", durationMin: 33, participants: 2,
    speaker: "Harshal Gupta", org: "Zenith Logistics", match: 78,
    quote: "Replace our 8-year-old driver app. Real-time routing, ePOD, in-app chat with dispatch.",
    facts: ["Proof of delivery needs a signature and a photo.", "Drivers often work with poor connectivity."] },
  { id: "tr-6", title: "Lumen Finance · Lending Platform", client: "Lumen Finance", date: "2026-04-03", durationMin: 58, participants: 4,
    speaker: "Rakesh Patel", org: "Lumen Finance", match: 69,
    quote: "A digital lending platform for MSMEs — instant pre-qualification, paperless KYC, 24-hour disbursal.",
    facts: ["Credit decisions must be explainable.", "Disbursal within 24 hours of approval."] },
];

/** Feedback the client leaves on the first draft in the walkthrough. */
export const SAMPLE_FEEDBACK = [
  { author: "Arjun Mehta", on: "FR-006", text: "Can we change commission to 4% for the first 50 sellers as a launch incentive? Rest of the terms look good." },
  { author: "Arjun Mehta", on: "FR-014", text: "Please add Kannada to Phase 2 launch languages along with Tamil — we have early demand from Bengaluru sellers." },
];
