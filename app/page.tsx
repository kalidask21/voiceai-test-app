"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, AudioLines, Check, ChevronDown, CircleStop, ClipboardList, Cpu, LoaderCircle, Mic, RefreshCw, ShieldCheck, Sparkles, Volume2, VolumeX } from "lucide-react";
import type { Level, ServiceStatus, SessionView } from "../lib/interview/types";
import { questionsFor, rubricScale } from "../lib/interview/questions";

type Activity = "ready" | "starting" | "recording" | "transcribing" | "thinking" | "synthesizing" | "speaking" | "evaluating";
const labels: Record<Activity, string> = { ready: "Ready for your answer", starting: "Starting your interview", recording: "Listening to your answer", transcribing: "Transcribing on your Mac", thinking: "Choosing the next question", synthesizing: "Preparing the voice", speaking: "Your interviewer is speaking", evaluating: "Evaluator is checking the rubric" };

async function requestJson<T>(url: string, data?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, data === undefined ? { signal, cache: "no-store" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data), signal });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Local request failed.");
  return result as T;
}

export default function Home() {
  const [level, setLevel] = useState<Level>("intermediate");
  const [session, setSession] = useState<SessionView | null>(null);
  const [health, setHealth] = useState<ServiceStatus | null>(null);
  const [activity, setActivity] = useState<Activity>("ready");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [speechMs, setSpeechMs] = useState<number | null>(null);
  const [transcriptionMs, setTranscriptionMs] = useState<number | null>(null);
  const [responseMs, setResponseMs] = useState<number | null>(null);
  const [recordedSeconds, setRecordedSeconds] = useState(0);
  const operation = useRef<AbortController | null>(null);
  const audioAbort = useRef<AbortController | null>(null);
  const playback = useRef<HTMLAudioElement | null>(null);
  const audioUrl = useRef<string | null>(null);
  const finishPlayback = useRef<(() => void) | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const microphone = useRef<MediaStream | null>(null);
  const recordTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runId = useRef(0);
  const mounted = useRef(true);
  const transcriptBottom = useRef<HTMLDivElement>(null);

  const stopSpeech = useCallback(() => {
    audioAbort.current?.abort();
    if (playback.current) { playback.current.pause(); playback.current.src = ""; playback.current = null; }
    if (audioUrl.current) { URL.revokeObjectURL(audioUrl.current); audioUrl.current = null; }
    finishPlayback.current?.(); finishPlayback.current = null;
  }, []);
  const releaseMicrophone = useCallback(() => {
    microphone.current?.getTracks().forEach(track => track.stop()); microphone.current = null;
    if (recordTimer.current) clearTimeout(recordTimer.current);
  }, []);
  const checkHealth = useCallback(async () => {
    try { const value = await requestJson<ServiceStatus>("/api/health"); if (mounted.current) setHealth(value); }
    catch { if (mounted.current) setError("Could not check local services. Is the app server running?"); }
  }, []);
  useEffect(() => {
    mounted.current = true;
    void checkHealth();
    return () => {
      mounted.current = false; runId.current++; operation.current?.abort(); stopSpeech();
      if (recorder.current) { recorder.current.onstop = null; if (recorder.current.state === "recording") recorder.current.stop(); }
      releaseMicrophone();
    };
  }, [checkHealth, releaseMicrophone, stopSpeech]);
  useEffect(() => { transcriptBottom.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [session?.turns.length]);
  useEffect(() => {
    if (activity !== "recording") return;
    const interval = setInterval(() => setRecordedSeconds(s => s + 1), 1000);
    return () => clearInterval(interval);
  }, [activity]);

  async function speak(next: SessionView, generation: number, responseStarted?: number, force = false) {
    if ((!voiceEnabled && !force) || !mounted.current) return;
    const turn = next.turns.filter(t => t.role === "interviewer").at(-1);
    if (!turn) return;
    stopSpeech();
    const controller = new AbortController(); audioAbort.current = controller;
    setActivity("synthesizing");
    try {
      const response = await fetch("/api/speech", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: next.id, turnId: turn.id }), signal: controller.signal });
      if (!response.ok) { const data = await response.json(); throw new Error(data.error || "Local speech generation failed."); }
      const blob = await response.blob();
      if (!mounted.current || generation !== runId.current || controller.signal.aborted) return;
      setSpeechMs(Number(response.headers.get("X-Synthesis-Ms")));
      const url = URL.createObjectURL(blob); audioUrl.current = url;
      const output = new Audio(url); playback.current = output;
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => { output.pause(); reject(new Error("Speech playback timed out. You can replay the question.")); }, 90_000);
        const finish = () => { clearTimeout(timer); resolve(); };
        finishPlayback.current = finish;
        output.onended = finish;
        output.onerror = () => { clearTimeout(timer); reject(new Error("Speech playback failed. Read the question or try Replay.")); };
        output.onplaying = () => { if (mounted.current) { setActivity("speaking"); if (responseStarted) setResponseMs(Math.round(performance.now() - responseStarted)); } };
        void output.play().catch(() => { clearTimeout(timer); reject(new Error("Browser blocked audio playback. Click Replay question to enable it.")); });
      });
    } catch (cause) {
      if (!controller.signal.aborted && mounted.current && generation === runId.current) setError(cause instanceof Error ? cause.message : "Speech unavailable. Text mode is still available.");
    } finally { if (audioAbort.current === controller) stopSpeech(); }
  }

  async function evaluate(next: SessionView, generation: number) {
    setActivity("evaluating");
    const result = await requestJson<SessionView>("/api/interview", { action: "evaluate", id: next.id }, operation.current?.signal);
    if (mounted.current && generation === runId.current) setSession(result);
  }
  async function runTask(task: (generation: number) => Promise<void>) {
    if (busy) return;
    setBusy(true); setError("");
    const generation = ++runId.current;
    const controller = new AbortController(); operation.current = controller;
    try { await task(generation); }
    catch (cause) { if (mounted.current && !controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again."); }
    finally { if (mounted.current && generation === runId.current) { setBusy(false); setActivity("ready"); } }
  }
  function start() {
    void runTask(async generation => {
      setActivity("starting"); setNotice(""); setDraft(""); setSpeechMs(null); setResponseMs(null); setTranscriptionMs(null);
      const next = await requestJson<SessionView>("/api/interview", { action: "start", level }, operation.current?.signal);
      setSession(next); await speak(next, generation);
    });
  }
  function submit() {
    if (!session || !draft.trim()) return;
    void runTask(async generation => {
      setActivity("thinking"); setNotice("");
      const began = performance.now();
      const next = await requestJson<SessionView>("/api/interview", { action: "answer", id: session.id, text: draft, expectedTurnId: session.turns.at(-1)?.id }, operation.current?.signal);
      setSession(next); setDraft("");
      await speak(next, generation, began);
      if (next.status !== "active") await evaluate(next, generation);
    });
  }
  function end() {
    if (!session) return;
    void runTask(async generation => {
      stopSpeech(); setActivity("thinking");
      const next = await requestJson<SessionView>("/api/interview", { action: "end", id: session.id }, operation.current?.signal);
      setSession(next); setDraft(""); setNotice("");
      await speak(next, generation); await evaluate(next, generation);
    });
  }
  function forget() {
    if (!session) return;
    void runTask(async () => {
      await requestJson("/api/interview", { action: "forget", id: session.id }, operation.current?.signal);
      stopSpeech(); setSession(null); setDraft(""); setNotice(""); setResponseMs(null); setTranscriptionMs(null); setSpeechMs(null);
    });
  }
  async function record() {
    if (busy || !session || session.status !== "active") return;
    setError(""); setNotice("");
    const generation = ++runId.current;
    setBusy(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error("This browser cannot record audio. Use a supported browser on localhost, or type your answer.");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (!mounted.current || generation !== runId.current) { stream.getTracks().forEach(track => track.stop()); return; }
      microphone.current = stream;
      const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find(t => MediaRecorder.isTypeSupported(t));
      const capture = new MediaRecorder(stream, mimeType ? { mimeType } : undefined); recorder.current = capture;
      const chunks: Blob[] = [];
      capture.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      capture.onerror = () => { releaseMicrophone(); if (capture.state === "recording") capture.stop(); };
      capture.onstop = async () => {
        releaseMicrophone(); recorder.current = null;
        if (!mounted.current || generation !== runId.current) return;
        const audio = new Blob(chunks, { type: capture.mimeType }); chunks.length = 0;
        const controller = new AbortController(); operation.current = controller;
        setActivity("transcribing");
        try {
          const response = await fetch("/api/transcribe", { method: "POST", headers: { "Content-Type": audio.type }, body: audio, signal: controller.signal });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || "Transcription failed.");
          if (mounted.current && generation === runId.current) { setDraft(old => old ? `${old}\n${data.text}` : data.text); setNotice(data.warning); setTranscriptionMs(data.durationMs); }
        } catch (cause) { if (mounted.current && !controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Transcription failed. Type your answer instead."); }
        finally { if (mounted.current && generation === runId.current) { setBusy(false); setActivity("ready"); } }
      };
      capture.start(); setRecordedSeconds(0); setActivity("recording");
      recordTimer.current = setTimeout(() => { if (capture.state === "recording") capture.stop(); }, 90_000);
    } catch (cause) {
      releaseMicrophone();
      if (mounted.current) { setBusy(false); setActivity("ready"); setError(cause instanceof DOMException && cause.name === "NotAllowedError" ? "Microphone access denied. Allow it in your browser, or type your answer." : cause instanceof Error ? cause.message : "Microphone unavailable."); }
    }
  }

  const active = session?.status === "active";
  const currentTurn = session?.turns.filter(t => t.role === "interviewer").at(-1);
  const working = ["starting", "transcribing", "thinking", "synthesizing", "evaluating"].includes(activity);
  const summary = session?.summary;
  const formatMs = (ms: number | null | undefined) => ms == null ? "—" : `${(ms / 1000).toFixed(1)}s`;

  return <main>
    <header><a className="brand" href="/"><span className="brand-icon"><AudioLines size={22}/></span>voice<span className="brand-period">.</span></a><span className="header-label">THINK OUT LOUD. LEARN AS YOU GO.</span><span className="docs-link"><ShieldCheck size={14}/> Local on your Mac</span></header>
    <section className="intro"><div className="eyebrow"><span/> YOUR JAVASCRIPT PRACTICE ROOM</div><h1>A little practice.<br/><span>A clearer next step.</span></h1><p>A focused interview, a voice that listens, and feedback you can use.<br/>Five topics. Your pace. Everything runs on this Mac.</p></section>
    <div className="interview-layout"><div className="interview-main">
      <section className="call-card" aria-label="JavaScript interview">
        <div className="card-top"><span className="assistant-label"><span className="mini-avatar"><Sparkles size={14}/></span>JavaScript interviewer</span><span className={`connection ${active ? "is-live" : ""}`}><span/>{active ? `TOPIC ${session.questionIndex + 1} OF ${session.totalQuestions}` : session ? "INTERVIEW ENDED" : "LOCAL PRACTICE"}</span></div>
        <div className={`orb-scene ${busy ? "active" : ""} ${activity === "speaking" ? "speaking" : ""}`}><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="orb"><div className="orb-shine"/>{working ? <LoaderCircle className="spin" size={43} strokeWidth={1.3}/> : <AudioLines size={55} strokeWidth={1.3}/>}</div></div>
        <div className="call-copy"><h2>{session ? activity === "ready" ? active ? session.currentTopic : "Room to grow. A place to start." : labels[activity] : "Let’s see what you know."}</h2><p role="status">{activity === "recording" ? `${recordedSeconds}s / 90s · Click stop when you finish` : activity === "ready" ? session ? active ? "Speak or type. Review your answer before sending." : "Your practice summary is below." : "A private space to practice your JavaScript skills." : labels[activity]}</p></div>
        {!session && <div className="start-options"><label htmlFor="level">Interview level</label><select id="level" value={level} onChange={e => setLevel(e.target.value as Level)} disabled={busy}><option value="junior">Junior · fundamentals</option><option value="intermediate">Intermediate · practical fluency</option><option value="senior">Senior · trade-offs & reliability</option></select><button className="start-button" onClick={start} disabled={busy}>{busy ? <LoaderCircle className="spin" size={17}/> : <Mic size={17}/>}Start interview<ArrowRight size={17}/></button></div>}
        {session && <div className="current-question"><span>{active ? "YOUR QUESTION" : "INTERVIEWER"}</span><p>{currentTurn?.text}</p>{activity === "speaking" || activity === "synthesizing" ? <button className="text-button" onClick={stopSpeech}><VolumeX size={14}/>Stop speech</button> : <button className="text-button" disabled={busy} onClick={() => { void runTask(generation => speak(session, generation, undefined, true)); }}><Volume2 size={14}/>Replay {active ? "question" : "closing"}</button>}</div>}
        <div className="voice-setting"><label><input type="checkbox" checked={voiceEnabled} onChange={e => { setVoiceEnabled(e.target.checked); if (!e.target.checked) stopSpeech(); }}/><Volume2 size={13}/> Spoken questions</label><span>macOS voice · English</span></div>
        <div className="card-bottom"><span><Cpu size={13}/> Local inference</span><span><span className="tiny-dot"/> No audio or transcript saved</span></div>
      </section>
      {(error || session?.warning) && <div className="error" role="alert">{error || session?.warning}</div>}
      {active && <section className="answer-panel"><div className="answer-heading"><h2>Your answer</h2><span>{notice ? "REVIEW TRANSCRIPTION" : "SPEAK OR TYPE"}</span></div><textarea aria-label="Your answer" placeholder="Think it through. Explain your reasoning, and use an example if you can…" value={draft} onChange={e => setDraft(e.target.value)} maxLength={6000} disabled={busy} rows={5}/>{notice && <p className="transcription-notice">{notice}</p>}<div className="answer-actions">{activity === "recording" ? <button className="record-button recording" onClick={() => recorder.current?.stop()}><CircleStop size={17}/>Stop recording</button> : <button className="record-button" onClick={() => { void record(); }} disabled={busy || !health?.stt.ready}><Mic size={17}/>Record answer</button>}<button className="start-button" onClick={submit} disabled={busy || !draft.trim()}>Send answer<ArrowRight size={16}/></button></div><p className="answer-hint">{health?.stt.ready ? "The mic is only active while recording. Review the transcript before sending." : "Microphone transcription is offline. You can continue by typing."}</p><button className="text-button end-interview" disabled={busy} onClick={end}>End interview & get feedback</button></section>}
      {session && <section className="transcript"><div className="transcript-heading"><span><AudioLines size={16}/>Interview transcript<span className="optional">MEMORY ONLY</span></span></div><div className="transcript-body" aria-live="polite">{session.turns.map(turn => <div className={`message ${turn.role === "candidate" ? "user" : "assistant"}`} key={turn.id}><span>{turn.role === "candidate" ? "YOU · CONFIRMED ANSWER" : "INTERVIEWER"}</span><p>{turn.text}</p></div>)}<div ref={transcriptBottom}/></div></section>}
      {session && !active && <section className="summary-panel"><div className="answer-heading"><h2>Interview summary</h2><span>DELEGATED EVALUATOR</span></div>{summary ? <><div className="summary-score"><strong>{summary.maxScore ? `${summary.score} / ${summary.maxScore}` : "Not scored"}</strong><span>evidenced rubric criteria<br/>{summary.assessed} assessed · {summary.answered} answered · {summary.totalQuestions} topics</span></div><p className="summary-note">{summary.note}</p>{summary.assessments.map(item => <details className="assessment" key={item.questionId} open={item.score === null}><summary>{item.topic}<span>{item.score === null ? "Evaluation unavailable" : `${item.score} / ${item.maxScore}`}</span><ChevronDown size={14}/></summary><p>{item.feedback}</p>{item.criteria.map(c => <div className="criterion" key={c.id}><span className={c.met ? "met" : "unmet"}>{c.met ? <Check size={14}/> : "○"}</span><div><p>{c.description}</p>{c.evidence && <blockquote>“{c.evidence}”</blockquote>}</div></div>)}</details>)}{summary.answered === 0 && <p>No answers submitted. Start another interview to get feedback.</p>}</> : <p>{activity === "evaluating" ? "Checking confirmed answers against the rubric, one topic at a time…" : "Your summary is ready to generate."}</p>}<div className="summary-actions"><button className="record-button" disabled={busy} onClick={() => { void runTask(generation => evaluate(session, generation)); }}><RefreshCw size={14}/>{summary ? "Retry unassessed topics" : "Generate summary"}</button><button className="text-button" disabled={busy} onClick={forget}>Clear & start again</button></div></section>}
    </div><aside>
      <section className="side-card"><div className="side-heading"><Cpu size={16}/><h2>On this Mac</h2><button className="icon-button" aria-label="Refresh local service status" onClick={() => { void checkHealth(); }}><RefreshCw size={13}/></button></div>{(["llm", "stt", "tts"] as const).map(key => <div className="service" key={key}><span className={`service-dot ${health?.[key].ready ? "ok" : ""}`}/><div><strong>{key === "llm" ? "Language model" : key === "stt" ? "Speech recognition" : "Spoken replies"}</strong><p>{health?.[key].detail || "Checking local service…"}</p>{key === "llm" && health && <small>{health.llm.model}</small>}</div></div>)}<p className="hardware-note">Apple M5 · 32 GB unified memory</p></section>
      <section className="side-card"><div className="side-heading"><Sparkles size={16}/><h2>Two roles, one model</h2></div><div className="agent-role"><span className="role-number">01</span><div><strong>Interviewer</strong><p>Asks focused questions and selects one relevant follow-up.</p><span className="role-status">{activity === "thinking" ? "SELECTING FOLLOW-UP" : active ? "IN THE CONVERSATION" : "READY"}</span></div></div><div className="agent-role"><span className="role-number">02</span><div><strong>Delegated evaluator</strong><p>Checks transcript evidence after the spoken interview ends.</p><span className="role-status">{activity === "evaluating" ? "EVALUATING" : summary ? "SUMMARY READY" : "WAITS UNTIL THE END"}</span></div></div></section>
      <section className="side-card rubric-card"><div className="side-heading"><ClipboardList size={16}/><h2>The practice rubric</h2></div><p>Three explicit criteria per topic. One point for each criterion demonstrated in your confirmed answers.</p><div className="rubric-scale">{rubricScale.map(item => <span key={item}>{item}</span>)}</div>{questionsFor(session?.level || level).map(q => <details key={q.id}><summary>{q.topic}<ChevronDown size={13}/></summary><ul>{q.criteria.map(c => <li key={c.id}>{c.description}</li>)}</ul></details>)}<p className="rubric-disclaimer">Practice feedback only. Model judgments should be reviewed by a person.</p></section>
      {session && <section className="side-card timing-card"><div className="side-heading"><AudioLines size={16}/><h2>Measured latency</h2></div><dl><div><dt>Transcription</dt><dd>{formatMs(transcriptionMs)}</dd></div><div><dt>Interviewer decision</dt><dd>{formatMs(session.lastTurnMs)}</dd></div><div><dt>Speech synthesis</dt><dd>{formatMs(speechMs)}</dd></div><div><dt>Send → first audio</dt><dd>{formatMs(responseMs)}</dd></div></dl><p>Push-to-talk includes transcript review. “Send → first audio” excludes review and transcription time.</p></section>}
    </aside></div>
    <footer><span>A space to think out loud.</span><span>Local AI · No account · Nothing sent to a cloud model</span></footer>
  </main>;
}
