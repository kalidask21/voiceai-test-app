import test from "node:test";
import assert from "node:assert/strict";
import { InterviewService } from "../lib/interview/service";
import { assessAnswer, selectFollowUp } from "../lib/interview/agents";
import { questionsFor } from "../lib/interview/questions";
import { localUrl } from "../lib/providers/ollama";
import type { LanguageProvider, ModelRequest } from "../lib/providers/contracts";
import type { SessionView, Turn } from "../lib/interview/types";

class FakeProvider implements LanguageProvider {
  calls: ModelRequest[] = [];
  constructor(public value: unknown = { selection: "next" }, public fail = false) {}
  async generate(request: ModelRequest) { this.calls.push(request); if (this.fail) throw new Error("Service offline"); return { value: this.value, durationMs: 5 }; }
}
const answer = (service: InterviewService, session: SessionView, text = "A confirmed answer.") => service.answer(session.id, "owner", text, session.turns.at(-1)!.id);
const question = questionsFor("intermediate")[0];
const evidence = "let and const are block scoped";
const turns: Turn[] = [{ id: "a", role: "candidate", questionId: question.id, text: evidence, at: 1 }];
function assessmentValue(quote = "e1") { return { criteria: question.criteria.map((c, i) => ({ id: c.id, met: i === 0, evidenceId: i === 0 ? quote : "" })), feedback: "Scope is demonstrated; initialization and binding behavior need more detail." }; }

test("banks have unique criteria and bounded follow-ups at every level", () => {
  for (const level of ["junior", "intermediate", "senior"] as const) {
    const questions = questionsFor(level);
    assert.equal(questions.length, 5);
    assert.equal(new Set(questions.map(q => q.id)).size, 5);
    for (const q of questions) { assert.equal(q.criteria.length, 3); assert.equal(new Set(q.criteria.map(c => c.id)).size, 3); assert.ok(q.followUps.length > 0); }
  }
});
test("five answers complete the interview without invoking the evaluator", async () => {
  const model = new FakeProvider(); const service = new InterviewService(model);
  let session = service.start("owner", "intermediate");
  for (let i = 0; i < 5; i++) session = await answer(service, session);
  assert.equal(session.status, "completed"); assert.equal(session.turns.filter(t => t.role === "candidate").length, 5);
  assert.ok(model.calls.every(call => call.role === "interviewer"));
});
test("a question can receive at most one curated follow-up", async () => {
  const model = new FakeProvider({ selection: "mutation" }); const service = new InterviewService(model);
  let s = service.start("owner", "junior");
  s = await answer(service, s); assert.equal(s.questionIndex, 0); assert.match(s.turns.at(-1)!.text, /user.name/);
  s = await answer(service, s); assert.equal(s.questionIndex, 1); assert.equal(model.calls.length, 1);
});
test("local model failure preserves the answer and uses a bank question", async () => {
  const service = new InterviewService(new FakeProvider(undefined, true));
  const s = await answer(service, service.start("owner", "junior"));
  assert.equal(s.turns.filter(t => t.role === "candidate").length, 1); assert.match(s.warning!, /no score/); assert.equal(s.questionIndex, 0);
});
test("stale/duplicate submissions and cross-browser access are rejected", async () => {
  const service = new InterviewService(new FakeProvider()); const s = service.start("owner", "junior");
  await answer(service, s);
  await assert.rejects(answer(service, s), /older turn/);
  assert.throws(() => service.read(s.id, "stranger"), /unavailable/);
  await assert.rejects(service.answer(s.id, "owner", " ", service.read(s.id, "owner").turns.at(-1)!.id), /1 and 6000/);
});
test("ending early leaves unanswered questions unassessed", async () => {
  const model = new FakeProvider(); const service = new InterviewService(model);
  let s = service.start("owner", "intermediate"); s = await answer(service, s, evidence); service.end(s.id, "owner");
  model.value = assessmentValue(); s = await service.evaluate(s.id, "owner");
  assert.equal(s.summary?.answered, 1); assert.equal(s.summary?.assessed, 1); assert.equal(s.summary?.score, 1); assert.equal(s.summary?.maxScore, 3);
  assert.equal(model.calls.at(-1)?.role, "evaluator");
});
test("valid evaluation requires exact candidate evidence", async () => {
  const result = await assessAnswer(new FakeProvider(assessmentValue()), question, turns, "intermediate");
  assert.equal(result.score, 1); assert.equal(result.criteria[0].evidence, evidence);
  await assert.rejects(assessAnswer(new FakeProvider(assessmentValue("a statement the candidate never made")), question, turns, "intermediate"), /could not be verified/);
});
test("duplicate, missing, and malformed criteria cannot produce a score", async () => {
  const duplicate = assessmentValue(); duplicate.criteria[1].id = duplicate.criteria[0].id;
  await assert.rejects(assessAnswer(new FakeProvider(duplicate), question, turns, "intermediate"), /duplicate/);
  await assert.rejects(assessAnswer(new FakeProvider({ criteria: [], feedback: "ok" }), question, turns, "intermediate"), /match the rubric/);
  await assert.rejects(selectFollowUp(new FakeProvider({ selection: "invented" }), question, ["answer"], "intermediate"), /invalid question/);
});
test("failed evaluation stays unscored and can be retried", async () => {
  const model = new FakeProvider(); const service = new InterviewService(model);
  const s = await answer(service, service.start("owner", "intermediate"), evidence); service.end(s.id, "owner");
  model.fail = true;
  const failed = await service.evaluate(s.id, "owner"); assert.equal(failed.summary?.assessed, 0); assert.equal(failed.summary?.assessments[0].score, null);
  model.fail = false; model.value = assessmentValue();
  const retried = await service.evaluate(s.id, "owner"); assert.equal(retried.summary?.assessed, 1);
  const callCount = model.calls.length; await service.evaluate(s.id, "owner"); assert.equal(model.calls.length, callCount);
});
test("active sessions cannot be evaluated and forgotten sessions cannot be read", async () => {
  const service = new InterviewService(new FakeProvider()); const s = service.start("owner", "junior");
  await assert.rejects(service.evaluate(s.id, "owner"), /End the interview/);
  service.forget(s.id, "owner"); assert.throws(() => service.read(s.id, "owner"), /unavailable/);
});
test("an aborted answer does not mutate confirmed transcript", async () => {
  const controller = new AbortController(); controller.abort();
  const service = new InterviewService(new FakeProvider()); const s = service.start("owner", "junior");
  await assert.rejects(service.answer(s.id, "owner", "test", s.turns.at(-1)!.id, controller.signal), /cancelled/);
  assert.equal(service.read(s.id, "owner").turns.length, 1);
});
test("provider destinations are restricted to local HTTP services", () => {
  assert.equal(localUrl("http://127.0.0.1:11434", "test"), "http://127.0.0.1:11434");
  for (const url of ["https://api.openai.com", "http://example.com", "https://localhost:11434", "http://user:secret@localhost"]) assert.throws(() => localUrl(url, "test"), /loopback/);
});
test("concurrent submissions cannot advance the same interview twice", async () => {
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const provider: LanguageProvider = { generate: async () => { await waiting; return { value: { selection: "next" }, durationMs: 1 }; } };
  const service = new InterviewService(provider); const s = service.start("owner", "junior");
  const first = answer(service, s);
  await assert.rejects(answer(service, s), /already running/);
  release(); await first;
  assert.equal(service.read(s.id, "owner").questionIndex, 1);
});
