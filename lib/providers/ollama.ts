import type { LanguageProvider, ModelRequest } from "./contracts";

export function localUrl(raw: string, name: string): string {
  const url = new URL(raw);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.protocol !== "http:" || url.username || url.password) throw new Error(`${name} must be an HTTP loopback address.`);
  return url.origin;
}
export const modelName = () => process.env.LOCAL_LLM_MODEL || "qwen3:8b";
export const ollamaUrl = () => localUrl(process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434", "OLLAMA_BASE_URL");
export async function localModels(signal?: AbortSignal) {
  const response = await fetch(`${ollamaUrl()}/api/tags`, { signal: signal || AbortSignal.timeout(3000), cache: "no-store" });
  if (!response.ok) throw new Error("Ollama is unavailable.");
  const data = await response.json();
  return (data.models || []) as { name: string; remote_host?: string; remote_model?: string }[];
}

export class OllamaProvider implements LanguageProvider {
  constructor(private timeoutMs = 60_000) {}
  async generate(request: ModelRequest) {
    const started = performance.now();
    const model = modelName();
    const models = await localModels();
    const installed = models.find(m => m.name === model);
    if (!installed) throw new Error(`Local model ${model} is not installed. Run npm run setup:local.`);
    if (installed.remote_host || installed.remote_model || /cloud/i.test(model)) throw new Error("Cloud-backed Ollama models are disabled for this local prototype.");
    const signal = AbortSignal.any([AbortSignal.timeout(this.timeoutMs), ...(request.signal ? [request.signal] : [])]);
    let response: Response;
    try {
      response = await fetch(`${ollamaUrl()}/api/chat`, {
        method: "POST", signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, stream: false, think: false, keep_alive: "10m", messages: [{ role: "system", content: request.system }, { role: "user", content: request.input }], format: request.schema, options: { temperature: 0, num_ctx: 4096, num_predict: request.maxTokens } })
      });
    } catch { throw new Error("Local model timed out or was interrupted. Check Ollama and retry."); }
    if (!response.ok) throw new Error("Local model request failed. Check that Ollama is running and the model is supported.");
    const result = await response.json();
    try { return { value: JSON.parse(result.message.content) as unknown, durationMs: Math.round(performance.now() - started) }; }
    catch { throw new Error("The local model returned an invalid structured response. Please retry."); }
  }
}
