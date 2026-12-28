export type Level = "junior" | "intermediate" | "senior";
export type Turn = { id: string; role: "interviewer" | "candidate"; text: string; questionId: string; at: number };
export type Criterion = { id: string; description: string };
export type Question = { id: string; topic: string; prompt: string; criteria: Criterion[]; followUps: { id: string; prompt: string }[] };
export type Assessment = { questionId: string; topic: string; score: number | null; maxScore: number; criteria: { id: string; description: string; met: boolean; evidence: string }[]; feedback: string; durationMs: number };
export type InterviewSummary = { assessed: number; answered: number; totalQuestions: number; score: number; maxScore: number; assessments: Assessment[]; note: string };
export type SessionView = { id: string; level: Level; status: "active" | "completed" | "ended"; questionIndex: number; totalQuestions: number; currentTopic: string; turns: Turn[]; summary?: InterviewSummary; lastTurnMs?: number; warning?: string };
export type ServiceStatus = { llm: { ready: boolean; model: string; detail: string }; stt: { ready: boolean; detail: string }; tts: { ready: boolean; detail: string } };
