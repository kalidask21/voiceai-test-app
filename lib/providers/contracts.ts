export type ModelRequest = { role: "interviewer" | "evaluator"; system: string; input: string; schema: Record<string, unknown>; maxTokens: number; signal?: AbortSignal };
export interface LanguageProvider { generate(request: ModelRequest): Promise<{ value: unknown; durationMs: number }> }
export interface SpeechRecognitionProvider { transcribe(audio: Buffer, signal?: AbortSignal): Promise<{ text: string; durationMs: number; warning: string }> }
export interface SpeechProvider { synthesize(text: string, signal?: AbortSignal): Promise<{ audio: Buffer; contentType: string; durationMs: number }> }
