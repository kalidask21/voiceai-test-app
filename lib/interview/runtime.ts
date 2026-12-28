import { InterviewService, type InterviewState } from "./service";
import { OllamaProvider } from "../providers/ollama";
import { MacSpeechProvider, WhisperProvider } from "../providers/speech";
const globalRuntime = globalThis as typeof globalThis & { localInterviewState?: InterviewState };
// Preserve process-memory sessions across development hot reloads, never on disk.
export const interviews = new InterviewService(new OllamaProvider(), globalRuntime.localInterviewState ||= { sessions: new Map() });
export const recognition = new WhisperProvider();
export const speech = new MacSpeechProvider();
