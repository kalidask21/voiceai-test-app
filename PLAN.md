# Local AI interviewer

## Decisions
- Keep Next.js App Router and a TypeScript/Node backend; no cloud inference.
- JavaScript, selectable junior/intermediate/senior level; intermediate default.
- Apple M5 MacBook Pro, 10 CPU cores, 10 GPU cores, 32 GB unified memory, macOS 26.6.2.
- One shared local Ollama model (Qwen3 8B selected after a 4B scoring failure) behind separate interviewer/evaluator contracts.
- Whisper.cpp small.en for local STT; installed macOS speech voice for local TTS.
- Push-to-talk with editable transcript confirmation before submitting an answer.
- No audio/transcript persistence; session state expires from process memory.

## Checklist
- [x] Inspect repository and hardware; identify installed local services.
- [x] Check model/runtime compatibility and licenses.
- [x] Install and measure compact local model and speech runtime.
- [x] Add JavaScript question bank, explicit rubric, and bounded follow-ups.
- [x] Implement backend-owned interview state and local provider interfaces.
- [x] Separate interviewer and delegated evaluation roles.
- [x] Build interview UI, editable transcription, and speech playback.
- [x] Test rubric examples, unavailable services, malformed output, timeouts, and session flow.
- [x] Measure text, STT, TTS, and complete-turn timings.
- [x] Document setup, limitations, and manual microphone testing.

## Deferred until turn-taking is reliable
- Continuous listening, streaming, automatic turn detection, interruption.
- Separate physical helper model, cloud migration, production auth/deployment.

## Verification and practical limits
- 17 automated behavior/provider tests pass, including timeout and unavailable-service paths.
- Production build and TypeScript checks pass.
- Full API interview and local generated-audio round trip pass; strong synthetic fixtures score 15/15 with verified excerpts.
- Browser check confirms speech playback starts, Stop speech works, early-end summary renders, and reset clears test state.
- Qwen3 4B misgraded an incorrect answer; the shared 8B model matched the five synthetic fixture totals and fits this Mac's measured memory budget.
- Transcription can mishear technical words. Human review/editing is intentionally required before an answer is scored.
- The interviewer can ask a redundant bank follow-up. Quality checks are synthetic, not a human-reviewed validation study.
- [ ] Manual user check: real microphone permission/capture, accents, background noise, and microphone-to-speaker latency.
- [ ] Agree on real sample answers and review rubric judgments with a human before extending use beyond practice.
