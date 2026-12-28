import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import type { ServiceStatus, SessionView } from "../lib/interview/types";

async function main() {
  const base = process.env.APP_URL || "http://127.0.0.1:3001";
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base)) throw new Error("Use a loopback APP_URL.");
  let cookie = "";
  const headers = () => ({ Origin: base, "Content-Type": "application/json", Cookie: cookie });
  async function call(data: unknown, expectedStatus = 200) {
    const response = await fetch(`${base}/api/interview`, { method: "POST", headers: headers(), body: JSON.stringify(data) });
    const nextCookie = response.headers.get("set-cookie"); if (nextCookie) cookie = nextCookie.split(";")[0];
    const result = await response.json();
    assert.equal(response.status, expectedStatus, `Interview response expected ${expectedStatus}: ${result.error || "unexpected success"}`);
    return result as SessionView;
  }
  const health: ServiceStatus = await fetch(`${base}/api/health`).then(r => r.json());
  assert.ok(health.llm.ready && health.stt.ready && health.tts.ready, "All local services must be ready");
  assert.equal((await fetch(base)).status, 200);
  assert.equal((await fetch(`${base}/api/session`, { method: "POST" })).status, 410);
  assert.equal((await fetch(`${base}/api/interview`, { method: "POST", headers: { Origin: "http://example.com", "Content-Type": "application/json" }, body: JSON.stringify({ action: "start", level: "junior" }) })).status, 403);
  await call({ action: "start", level: "invalid" }, 400);
  let session = await call({ action: "start", level: "intermediate" });
  const answers = [
    "let and const are block scoped, whereas var is function scoped. A var binding reads as undefined before its initializer. let and const are in the temporal dead zone before initialization, so an early access throws ReferenceError. const prevents reassignment of the binding, but a const object can still have its properties mutated.",
    "A closure retains access to the lexical environment in which a function was created. The captured variable remains available even after the outer function returns. For example a factory can initialize a count variable and return a function that increments and returns that count, so successive calls share it.",
    "Synchronous code runs first. Promise callbacks are microtasks, so they run after the current task before the timer task. The microtask queue is drained before a timer runs. await pauses the async function, and its continuation is scheduled asynchronously; it does not block the main thread, even for an already resolved Promise.",
    "map transforms every array element and returns a new array; filter keeps only the elements for which its predicate is true. Neither method itself mutates the source array, but callbacks can mutate shared objects, and the returned array can still reference objects in the original array.",
    "I would await fetch in a try/catch to handle network errors. fetch resolves even on HTTP errors, so I check response.ok or status and throw a useful error for non-success responses. I show an error message with a retry option and reset the loading state in finally so it stops on both success and failure."
  ];
  const firstTurn = session.turns.at(-1)!.id;
  const start = performance.now();
  // Verify generated speech is returned from a backend-owned interviewer turn.
  const speechResponse = await fetch(`${base}/api/speech`, { method: "POST", headers: headers(), body: JSON.stringify({ id: session.id, turnId: firstTurn }) });
  assert.equal(speechResponse.status, 200); assert.match(speechResponse.headers.get("content-type")!, /audio/);
  const audio = await speechResponse.arrayBuffer(); assert.ok(audio.byteLength > 1000);
  const transcribed = await fetch(`${base}/api/transcribe`, { method: "POST", headers: { Origin: base, Cookie: cookie, "Content-Type": "audio/mpeg" }, body: audio });
  assert.equal(transcribed.status, 200); const transcript = await transcribed.json(); assert.ok(transcript.text.length > 0);
  const speechRoundTripMs = Math.round(performance.now() - start);
  const turnTimes: number[] = [];
  let submitted = 0;
  while (session.status === "active") {
    assert.ok(submitted < 11, "Bounded interview must finish after at most ten answers");
    session = await call({ action: "answer", id: session.id, expectedTurnId: session.turns.at(-1)!.id, text: answers[session.questionIndex] });
    turnTimes.push(session.lastTurnMs!); submitted++;
  }
  assert.equal(session.status, "completed");
  await call({ action: "answer", id: session.id, expectedTurnId: firstTurn, text: "duplicate" }, 409);
  session = await call({ action: "evaluate", id: session.id });
  assert.equal(session.summary?.answered, 5); assert.equal(session.summary?.assessed, 5);
  assert.equal(session.summary?.maxScore, 15);
  assert.ok((session.summary?.score || 0) >= 12, "Strong synthetic fixtures should demonstrate most criteria");
  for (const assessment of session.summary!.assessments) {
    for (const criterion of assessment.criteria.filter(c => c.met)) assert.ok(session.turns.some(t => t.role === "candidate" && t.questionId === assessment.questionId && t.text.includes(criterion.evidence)));
  }
  // Verify an ended interview cannot accept more answers, then erase test state.
  await call({ action: "answer", id: session.id, expectedTurnId: session.turns.at(-1)!.id, text: "extra" }, 409);
  await call({ action: "forget", id: session.id }); await call({ action: "read", id: session.id }, 404);
  const report = `# Local integration check\n\nRun: ${new Date().toISOString()}\n\n- Page and local service health: passed.\n- Disabled cloud route and cross-origin rejection: passed.\n- Invalid level: rejected.\n- Backend-generated speech and local transcription: passed (${speechRoundTripMs} ms combined, synthetic interviewer speech only).\n- Full intermediate interview: ${submitted} answers across 5 topics.\n- Confirmed-answer to interviewer decision times (ms): ${turnTimes.join(", ")}.\n- Delegated summary: ${session.summary?.score}/15 across all 5 assessed topics.\n- Every awarded criterion references an exact confirmed transcript excerpt.\n- Duplicate/late answers rejected; test session forgotten and no longer readable.\n\nBrowser microphone permission, real speaker accents/noise, and end-of-speech to audible browser playback still require a manual user test.\n`;
  await writeFile("INTEGRATION.md", report); console.log(report);
}
main().catch(error => { console.error(error instanceof Error ? error.message : "Integration check failed"); process.exitCode = 1; });
