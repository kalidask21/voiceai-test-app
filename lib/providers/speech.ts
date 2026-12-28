import { access, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { SpeechProvider, SpeechRecognitionProvider } from "./contracts";
import { localUrl } from "./ollama";
import { ffmpegPath, runProcess } from "./process";
export const whisperUrl = () => localUrl(process.env.WHISPER_BASE_URL || "http://127.0.0.1:8178", "WHISPER_BASE_URL");

export class WhisperProvider implements SpeechRecognitionProvider {
  async transcribe(audio: Buffer, signal?: AbortSignal) {
    const started = performance.now();
    const combined = AbortSignal.any([AbortSignal.timeout(45_000), ...(signal ? [signal] : [])]);
    // Candidate audio is decoded in pipes/memory only, never written to disk.
    const wav = await runProcess(ffmpegPath(), ["-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-t", "90", "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", "-f", "wav", "pipe:1"], audio, combined);
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "answer.wav");
    form.set("response_format", "json"); form.set("language", "en"); form.set("temperature", "0");
    let response: Response;
    try { response = await fetch(`${whisperUrl()}/inference`, { method: "POST", body: form, signal: combined }); }
    catch { throw new Error("Local transcription is unavailable or timed out. Start npm run speech:local, or type your answer."); }
    if (!response.ok) throw new Error("Local transcription failed. Try a shorter recording or type your answer.");
    const data = await response.json();
    const text = typeof data.text === "string" ? data.text.trim() : "";
    if (!text || /^\[.*\]$/.test(text)) throw new Error("No clear speech detected. Please record again or type your answer.");
    if (text.length > 6000) throw new Error("Transcript is too long. Please use a shorter answer.");
    return { text, durationMs: Math.round(performance.now() - started), warning: "Automatic transcription may mishear JavaScript terms. Review and edit before submitting; no confidence score is available." };
  }
}

export class MacSpeechProvider implements SpeechProvider {
  async synthesize(text: string, signal?: AbortSignal) {
    if (process.platform !== "darwin") throw new Error("The built-in speech provider requires macOS.");
    const start = performance.now();
    // Only generated interviewer speech uses a temporary file; always removed below.
    const dir = await mkdtemp(join(tmpdir(), "local-interviewer-"));
    try {
      const path = join(dir, "speech.aiff");
      await runProcess("/usr/bin/say", ["-v", process.env.LOCAL_TTS_VOICE || "Samantha", "-r", "185", "-o", path], text, signal);
      const audio = await runProcess(ffmpegPath(), ["-hide_banner", "-loglevel", "error", "-i", path, "-f", "mp3", "-codec:a", "libmp3lame", "-q:a", "5", "pipe:1"], undefined, signal);
      return { audio, contentType: "audio/mpeg", durationMs: Math.round(performance.now() - start) };
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
}
export async function audioToolsAvailable() {
  try { await Promise.all([access(ffmpegPath()), access("/usr/bin/say")]); return process.platform === "darwin"; } catch { return false; }
}
