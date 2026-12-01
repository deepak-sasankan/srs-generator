/** Shared domain types for SRS Creator. Imported by the server and the browser bundle. */

export type InputKind = "doc" | "image" | "video" | "audio" | "link";
export interface IngestedInput { id: string; name: string; kind: InputKind; summary: string; }

export interface QA { id: string; topic: string; question: string; why: string; answer?: string; skipped?: boolean; }

export interface Transcript {
  id: string; title: string; client: string; date: string; durationMin: number; participants: number;
  speaker: string; org: string; quote: string; match: number; facts: string[];
}

export type CoverStyle = "editorial" | "corporate" | "minimal";
export interface Template { icon: string; coverName: string; style: CoverStyle; }

export type Priority = "H" | "M" | "L";
export interface Req { id: string; text: string; priority: Priority; note?: string; }
export interface StackRow { layer: string; recommendation: string; rationale: string; }
export interface Risk { id: string; text: string; mitigation: string; }
export interface SrsSection { id: string; title: string; body: string[]; }

export interface Srs {
  title: string; projectName: string; industry: string; confidence: number;
  sections: SrsSection[]; functional: Req[]; nonFunctional: Req[]; stack: StackRow[];
  risks: Risk[]; openPoints: string[]; assumptions: string[];
}

export interface Feedback { id: string; author: string; on: string; text: string; applied?: boolean; }
export interface Version { label: string; date: string; note: string; srs: Srs; locked: boolean; }
export interface ChangeRequest { id: string; title: string; description: string; flaggedIn: string; status: "raised" | "flagged" | "processed" | "approved"; version?: string; }
export interface Comment { id: string; section: string; quote: string; text: string; resolved?: boolean; }

export interface PipelineLine { agent: "pipeline" | "intake" | "clarifier" | "tech" | "risk" | "drafter"; at: string; text: string; }
export interface PipelineRun { lines: PipelineLine[]; confidence: number; startConfidence: number; ms: number; }

export type Stage = "project" | "inputs" | "clarify" | "calls" | "template" | "pipeline" | "draft" | "review";
export const STAGES: Stage[] = ["project", "inputs", "clarify", "calls", "template", "pipeline", "draft", "review"];

export interface Project {
  id: string; name: string; brief: string; role: string; industry: string; createdAt: string; stage: Stage;
  inputs: IngestedInput[]; qa: QA[]; transcriptId?: string; template: Template;
  pipeline?: PipelineRun; versions: Version[]; feedback: Feedback[];
  reviewState: "none" | "published" | "reviewing" | "feedback" | "approved";
  locked: boolean; changeRequests: ChangeRequest[]; comments: Comment[];
}
