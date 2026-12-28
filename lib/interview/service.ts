import { randomUUID } from "node:crypto";
import { assessAnswer, selectFollowUp } from "./agents";
import { questionsFor } from "./questions";
import type { LanguageProvider } from "../providers/contracts";
import type { Assessment, Level, Question, SessionView, Turn } from "./types";

export class InterviewError extends Error {
  constructor(message: string, public status = 400) { super(message); this.name = "InterviewError"; }
}
type Session = { id: string; owner: string; level: Level; status: SessionView["status"]; questions: Question[]; index: number; followedUp: boolean; turns: Turn[]; assessments: Map<string, Assessment>; summary?: SessionView["summary"]; busy: boolean; touched: number; lastTurnMs?: number; warning?: string };
export type InterviewState = { sessions: Map<string, Session>; cleanup?: ReturnType<typeof setInterval> };
const expiry = 60 * 60 * 1000;
const closing = "Thanks for your answers. Your interview is complete. I’ll prepare an advisory summary based on the confirmed transcript.";
export class InterviewService {
  private sessions: Map<string, Session>;
  constructor(private provider: LanguageProvider, state: InterviewState = { sessions: new Map() }) {
    this.sessions = state.sessions;
    state.cleanup ||= setInterval(() => this.prune(), 60_000);
    state.cleanup.unref();
  }
  private prune() {
    for (const [id, session] of this.sessions) if (Date.now() - session.touched > expiry && !session.busy) this.sessions.delete(id);
  }
  private get(id: string, owner: string) {
    this.prune();
    const session = this.sessions.get(id);
    if (!session || session.owner !== owner) throw new InterviewError("Interview expired or unavailable. Start a new interview.", 404);
    session.touched = Date.now();
    return session;
  }
  private view(s: Session): SessionView {
    return { id: s.id, level: s.level, status: s.status, questionIndex: s.index, totalQuestions: s.questions.length, currentTopic: s.questions[Math.min(s.index, s.questions.length - 1)].topic, turns: [...s.turns], summary: s.summary, lastTurnMs: s.lastTurnMs, warning: s.warning };
  }
  private speak(s: Session, text: string, questionId: string) {
    s.turns.push({ id: randomUUID(), role: "interviewer", text, questionId, at: Date.now() });
  }
  start(owner: string, level: Level) {
    this.prune();
    // One active interview per browser; a new interview forgets the previous one.
    for (const [id, s] of this.sessions) if (s.owner === owner && !s.busy) this.sessions.delete(id);
    if (this.sessions.size >= 20) throw new InterviewError("Too many local interviews. Please try again later.", 429);
    const s: Session = { id: randomUUID(), owner, level, questions: questionsFor(level), status: "active", index: 0, followedUp: false, turns: [], assessments: new Map(), busy: false, touched: Date.now() };
    this.speak(s, `Hi, I’m your local AI interviewer. We’ll cover five JavaScript topics at ${level} level. Take your time. ${s.questions[0].prompt}`, s.questions[0].id);
    this.sessions.set(s.id, s);
    return this.view(s);
  }
  read(id: string, owner: string) { return this.view(this.get(id, owner)); }
  async answer(id: string, owner: string, text: string, expectedTurnId: string, signal?: AbortSignal) {
    const s = this.get(id, owner);
    if (s.busy) throw new InterviewError("An interview operation is already running.", 409);
    if (s.status !== "active") throw new InterviewError("This interview has ended.", 409);
    if (s.turns.at(-1)?.id !== expectedTurnId) throw new InterviewError("This answer belongs to an older turn. Refresh the interview state.", 409);
    if (!text.trim() || text.length > 6000) throw new InterviewError("Use an answer between 1 and 6000 characters.");
    s.busy = true;
    s.warning = undefined;
    const start = performance.now();
    const question = s.questions[s.index];
    const answer: Turn = { id: randomUUID(), role: "candidate", text: text.trim(), questionId: question.id, at: Date.now() };
    try {
      let followUp: Question["followUps"][number] | undefined;
      if (!s.followedUp) {
        try { ({ followUp } = await selectFollowUp(this.provider, question, [answer.text], s.level, signal)); }
        catch (error) {
          if (signal?.aborted) throw new InterviewError("Answer was cancelled. It has not been submitted.", 499);
          // A failed local service never causes made-up grading or loses the answer.
          followUp = question.followUps[0];
          s.warning = `${error instanceof Error ? error.message : "Local model unavailable."} Using a question-bank follow-up; no score was generated.`;
        }
      }
      if (signal?.aborted) throw new InterviewError("Answer was cancelled. It has not been submitted.", 499);
      s.turns.push(answer);
      if (followUp) {
        s.followedUp = true;
        this.speak(s, followUp.prompt, question.id);
      } else {
        s.index++;
        s.followedUp = false;
        if (s.index >= s.questions.length) { s.status = "completed"; this.speak(s, closing, question.id); }
        else this.speak(s, `Thank you. ${s.questions[s.index].prompt}`, s.questions[s.index].id);
      }
      s.lastTurnMs = Math.round(performance.now() - start);
      s.touched = Date.now();
      return this.view(s);
    } finally { s.busy = false; }
  }
  end(id: string, owner: string) {
    const s = this.get(id, owner);
    if (s.busy) throw new InterviewError("Wait for the current turn to finish before ending.", 409);
    if (s.status === "active") {
      s.status = "ended";
      this.speak(s, "Thanks for practicing. I’ll summarize the answers you submitted. Unanswered topics will remain unassessed.", s.questions[s.index].id);
    }
    return this.view(s);
  }
  async evaluate(id: string, owner: string, signal?: AbortSignal) {
    const s = this.get(id, owner);
    if (s.status === "active") throw new InterviewError("End the interview before requesting the delegated summary.", 409);
    if (s.busy) throw new InterviewError("An interview operation is already running.", 409);
    s.busy = true;
    try {
      const answered = s.questions.filter(q => s.turns.some(t => t.role === "candidate" && t.questionId === q.id));
      for (const question of answered) {
        if (s.assessments.get(question.id)?.score !== null && s.assessments.has(question.id)) continue;
        if (signal?.aborted) throw new InterviewError("Summary was cancelled. You can retry it.", 499);
        try { s.assessments.set(question.id, await assessAnswer(this.provider, question, s.turns, s.level, signal)); }
        catch (error) {
          if (signal?.aborted) throw new InterviewError("Summary was cancelled. You can retry it.", 499);
          s.assessments.set(question.id, { questionId: question.id, topic: question.topic, score: null, maxScore: question.criteria.length, criteria: [], feedback: error instanceof Error ? error.message : "Evaluation unavailable. Retry the summary.", durationMs: 0 });
        }
      }
      const assessments = [...s.assessments.values()];
      const scored = assessments.filter(a => a.score !== null);
      s.summary = { assessed: scored.length, answered: answered.length, totalQuestions: s.questions.length, score: scored.reduce((sum, a) => sum + a.score!, 0), maxScore: scored.reduce((sum, a) => sum + a.maxScore, 0), assessments, note: "AI-generated practice feedback, not a hiring decision. One point per evidenced rubric criterion. Unanswered and failed evaluations are not scored; speech recognition and model judgments can be wrong." };
      s.touched = Date.now();
      return this.view(s);
    } finally { s.busy = false; }
  }
  forget(id: string, owner: string) {
    const s = this.get(id, owner);
    if (s.busy) throw new InterviewError("Wait for the current operation to finish before clearing.", 409);
    this.sessions.delete(id);
  }
}
