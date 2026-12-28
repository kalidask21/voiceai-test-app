import { NextRequest } from "next/server";
import { failure, guard, reply } from "../../../lib/http";
import { localModels, modelName } from "../../../lib/providers/ollama";
import { audioToolsAvailable, whisperUrl } from "../../../lib/providers/speech";
export const runtime = "nodejs";
export async function GET(request: NextRequest) {
  try {
    guard(request);
    const [llm, stt, tts] = await Promise.all([
      localModels().then(models => {
        const installed = models.find(m => m.name === modelName());
        const ready = !!installed && !installed.remote_host && !installed.remote_model && !/cloud/i.test(modelName());
        return { ready, model: modelName(), detail: ready ? "Local model installed; first turn may need warm-up." : "Install a local model with npm run setup:local." };
      }).catch(() => ({ ready: false, model: modelName(), detail: "Ollama unavailable. Start Ollama locally." })),
      fetch(`${whisperUrl()}/`, { signal: AbortSignal.timeout(2500), cache: "no-store" }).then(r => ({ ready: r.ok, detail: r.ok ? "Whisper running locally on this Mac." : "Run npm run speech:local." })).catch(() => ({ ready: false, detail: "Run npm run speech:local to enable microphone transcription." })),
      audioToolsAvailable().then(ready => ({ ready, detail: ready ? "macOS speech + FFmpeg available; playback is checked when used." : "macOS speech or FFmpeg unavailable. Text mode still works." }))
    ]);
    return reply({ llm, stt, tts });
  } catch (error) { return failure(error); }
}
