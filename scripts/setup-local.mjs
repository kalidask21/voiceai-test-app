import { createReadStream, createWriteStream } from 'node:fs';
import { access, mkdir, rename, rm, stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { loadEnvFile } from 'node:process';
import { createHash } from 'node:crypto';
try { loadEnvFile('.env.local'); } catch {}
if (process.platform !== 'darwin') throw new Error('This prototype uses macOS speech. Configure a different SpeechProvider on other platforms.');
await access('/opt/homebrew/bin/ffmpeg').catch(() => { throw new Error('Install FFmpeg: brew install ffmpeg'); });
await access('/opt/homebrew/bin/whisper-server').catch(() => { throw new Error('Install Whisper: brew install whisper.cpp'); });
const base = new URL(process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434');
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) || base.protocol !== 'http:') throw new Error('Ollama must be on a loopback HTTP address.');
const model = process.env.LOCAL_LLM_MODEL || 'qwen3:8b';
if (/cloud/i.test(model)) throw new Error('Cloud models are disabled.');
console.log(`Installing local language model ${model} (Qwen3 8B default is about 5.2 GB).`);
const pull = await fetch(`${base.origin}/api/pull`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, stream: false }) });
if (!pull.ok) throw new Error('Could not pull the model. Start Ollama first.');
const result = await pull.json();
if (result.error) throw new Error('Local model download failed.');
await mkdir('.local/models', { recursive: true });
const modelPath = '.local/models/ggml-small.en.bin';
if (!(await stat(modelPath).catch(() => null))?.size) {
  console.log('Downloading Whisper small.en (about 488 MB, MIT license).');
  const response = await fetch('https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en.bin');
  if (!response.ok || !response.body) throw new Error('Whisper model download failed.');
  try { await pipeline(Readable.fromWeb(response.body), createWriteStream(`${modelPath}.part`)); await rename(`${modelPath}.part`, modelPath); }
  finally { await rm(`${modelPath}.part`, { force: true }); }
}
const hash = createHash('sha256'); for await (const chunk of createReadStream(modelPath)) hash.update(chunk);
console.log(`Whisper file SHA-256: ${hash.digest('hex')}`);
console.log('Setup complete. Run npm run speech:local in one terminal and npm run dev in another.');
