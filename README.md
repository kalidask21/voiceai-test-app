# Voice — Local JavaScript Interviewer

A local-first interview practice app built with Next.js, React, TypeScript, and a Node.js backend. Choose junior, intermediate, or senior JavaScript, answer five focused questions by voice or text, and receive advisory feedback grounded in your confirmed transcript. Intermediate is the default.

## Run on this Mac

Hardware checked: Apple M5 MacBook Pro, 10 CPU cores, 10 GPU cores, **32 GB unified memory**, macOS 26.6.2. Apple Silicon uses shared memory rather than separate dedicated VRAM.

Prerequisites: Node.js 20.9+ (tested with 25.6.0), Homebrew, and a running [Ollama](https://ollama.com/download/mac) service. The setup scripts use built-in Node fetch and environment-file loading; use Node 22+ for the scripts.

```sh
npm install
brew install ffmpeg whisper.cpp
# For a new setup only; preserve an existing .env.local:
cp .env.example .env.local
npm run setup:local
```

The setup downloads **Qwen3 8B** (~5.2 GB) and **Whisper small.en** (~488 MB). It requires internet for installation/downloads. Interview inference does not require internet. Both roles share one local model; a second LLM is not required. A tested 4B candidate misgraded an incorrect answer, so the already-installed 8B model was selected after matching the synthetic rubric fixtures. This is a measured starting point, not a general quality guarantee.

In separate terminals:

```sh
npm run speech:local
```

```sh
npm run dev
```

Open **http://127.0.0.1:3001**. Port 3001 avoids another app already running on port 3000 on this Mac. Start Ollama using the installed app, or `ollama serve` if it is not running. The language model stays loaded for ten minutes after use; the first inference may be slower.

Whisper listens only on `127.0.0.1:8178`, Ollama on `127.0.0.1:11434`, and Next.js on `127.0.0.1:3001`. The UI reports each service's availability. The Whisper launcher suppresses runtime output because the native server can print recognized words; it does not save transcript logs.

## Interview flow

1. Choose a level and start the interview. Questions are spoken with the installed macOS Samantha voice; turn off **Spoken questions** for text-only practice.
2. Click **Record answer**, speak, then **Stop recording**. Recording is capped at 90 seconds. Microphone tracks are released immediately after stopping.
3. Local Whisper transcribes the recording. **Review and edit the text**, especially JavaScript terms, before selecting **Send answer**. You can also type an entire answer.
4. The interviewer chooses a bank-approved follow-up or advances to the next topic. At most one follow-up is allowed per topic. If the LLM is unavailable, a clearly labeled bank-question fallback preserves the answer; it does not invent an evaluation.
5. Complete all five topics, or select **End interview & get feedback**. The delegated evaluator then checks submitted answers sequentially. It does not compete with immediate spoken responses.
6. Inspect criterion-level evidence in the summary. Failed evaluations remain **unscored** and can be retried. Unanswered topics do not count as failed answers. **Clear & start again** removes the session from backend memory.

Microphone permission and a browser supporting MediaRecorder are needed for voice input. HTTPS or localhost is required by browsers. Text mode remains usable if microphone permission, speech generation, or transcription fails. **Replay question** explicitly retries speech even when automatic spoken questions are disabled. The app does not change system volume.

## Roles, question bank, and rubric

The **interviewer** owns the conversation, asks fixed questions, and selects relevant bounded follow-ups. The **delegated evaluator** returns structured judgments to the backend after the spoken interview. These are separate roles/prompts behind the same `LanguageProvider`, not two voices or two physical models.

Five topics: variables/scope, closures, promises/event loop, arrays/mutation, and error handling. Senior prompts emphasize stale closures, structural sharing, cancellation, and concurrency. Each topic has **three explicit binary criteria**, giving 15 possible points for a fully assessed interview. A point requires a numbered transcript excerpt selected by the evaluator; the backend resolves it to an exact candidate quote. This prevents fabricated quotes but cannot guarantee that a model's semantic judgment is correct. Feedback is advisory practice material, never an automated hiring decision.

Question bank and rubric: `lib/interview/questions.ts`. Agent contracts and structured validation: `lib/interview/agents.ts`. Backend session management: `lib/interview/service.ts`.

LangChain.js was not needed for the initial fixed workflow: provider contracts, structured outputs, explicit orchestration, and tests keep the two roles distinct without adding an agent/tool loop. A future LangChain adapter can implement `LanguageProvider` without changing the UI.

## Architecture and data handling

Browser → Next.js backend → local services. The browser never calls a model service directly and never receives provider credentials.

- `LanguageProvider`: Ollama `/api/chat`, schema-constrained outputs, temperature zero, 4096-token context, 60-second per-call timeout. Model tags identifying cloud-backed models are rejected. Service URLs must be loopback HTTP addresses.
- `SpeechRecognitionProvider`: candidate audio is decoded to 16 kHz mono WAV by FFmpeg **through pipes**, then passed to local Whisper as an in-memory upload. No candidate recording is written to disk by this application.
- `SpeechProvider`: macOS `say` generates interviewer speech in a temporary file, FFmpeg encodes it for browser playback, and the file is removed in `finally`. No candidate speech is used by the TTS component.
- Session state and transcripts exist only in browser/server memory. They are cleared on explicit reset, process restart, or after one hour of inactivity (cleanup runs every minute). Reloading the browser does not recover an interview. An HTTP-only same-site cookie binds a session to its browser; it is not production authentication.
- Model files are downloaded to the ignored `.local/models` folder; Ollama manages its own model storage. Installation logs and test reports contain synthetic test material only.
- The old `/api/session` cloud Realtime route returns 410. An existing `OPENAI_API_KEY` is unused. No Vertex AI, Bedrock, or OpenAI inference is performed.

This is a loopback-only prototype. Production authentication, rate limits, multi-process storage, deployment, and cloud migration are outside this implementation. Push-to-talk uses HTTP audio uploads, not WebRTC; continuous streaming, automatic turn detection, and interruption are deliberately deferred until the turn-taking flow is validated with real users.

## Models, runtime support, and licenses

| Component | Choice | Support / license |
|---|---|---|
| Local LLM | Qwen3 8B, Q4_K_M | [Ollama model card](https://ollama.com/library/qwen3:8b), Apache-2.0; tested on this M5 through Ollama 0.40.26 |
| STT | Whisper small.en through whisper.cpp 1.9.6 | [Runtime](https://github.com/ggml-org/whisper.cpp) and [converted models](https://huggingface.co/ggerganov/whisper.cpp), MIT; Apple Silicon/Metal support; [Homebrew formula](https://formulae.brew.sh/formula/whisper.cpp) |
| TTS | Installed Samantha voice through macOS `say` | Proprietary macOS-provided runtime/voice, governed by Apple's installed software terms; no voice model is redistributed |
| Audio conversion | Installed FFmpeg | License depends on build options; see `ffmpeg -L` for the installed build |

Model size is not a performance guarantee. The initial base.en transcription test misheard technical words; small.en was compared on the same synthetic utterance before selecting it. See [BENCHMARK.md](BENCHMARK.md) for observed timings and remaining limitations. Real accents/noise still require testing. No component is claimed to be universally “best.”

Configure local providers in `.env.local` using `.env.example`. Never commit secrets. The scripts default to Apple Silicon Homebrew paths; change `FFMPEG_PATH` and `WHISPER_SERVER_PATH` if installed elsewhere. `WHISPER_MODEL_PATH` selects the local Whisper model file. If changing its name, update the health/benchmark documentation accordingly. `LOCAL_TTS_VOICE` must name an already installed `say -v '?'` voice.

## Verification

```sh
npm test                 # offline unit/behavior tests; no local services needed
npm run typecheck
npm run build
npm run benchmark        # synthetic rubric + TTS/STT tests; local services required
npm run test:integration # full API interview + speech round trip; app/services required
```

[BENCHMARK.md](BENCHMARK.md) records model and speech timings. [INTEGRATION.md](INTEGRATION.md) records the full local API check. These use synthetic answers with hand-authored expected results, not a human-reviewed evaluation dataset. The UI also measures transcription, interviewer decision, synthesis, and Send → first browser audio. Transcript review time is excluded from the last metric.

Before treating continuous voice as ready, manually test microphone permissions, real speech with technical terms, background noise, playback, and end-of-speech → first audible response on the target browser. The automated speech round trip does not simulate a real microphone, human review, or browser speaker latency.
