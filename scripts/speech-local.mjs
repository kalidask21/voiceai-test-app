import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadEnvFile } from 'node:process';
try { loadEnvFile('.env.local'); } catch {}
const model = resolve(process.env.WHISPER_MODEL_PATH || '.local/models/ggml-small.en.bin');
try { await access(model); } catch { console.error('Whisper model missing. Run npm run setup:local first.'); process.exit(1); }
let occupied = false;
try { occupied = (await fetch('http://127.0.0.1:8178/', { signal: AbortSignal.timeout(500) })).ok; } catch {}
if (occupied) { console.error('Port 8178 is already serving a local service. Stop that instance before starting another.'); process.exit(1); }
// Whisper's default stderr includes recognized text. Discard runtime output to avoid transcript logs.
const child = spawn(process.env.WHISPER_SERVER_PATH || '/opt/homebrew/bin/whisper-server', ['--host', '127.0.0.1', '--port', '8178', '-m', model, '-l', 'en', '-t', '4', '-bo', '1', '-bs', '1'], { stdio: ['ignore', 'ignore', 'ignore'] });
let ready = false;
let stopping = false;
const deadline = setTimeout(() => { console.error('Whisper did not become ready within 30 seconds. Check model and Metal support.'); child.kill('SIGTERM'); }, 30_000);
const timer = setInterval(async () => {
  try {
    const r = await fetch('http://127.0.0.1:8178/', { signal: AbortSignal.timeout(500) });
    if (r.ok) { ready = true; clearInterval(timer); clearTimeout(deadline); console.log('Local Whisper is ready at 127.0.0.1:8178. No audio or transcript logs are retained.'); }
  } catch {}
}, 700);
function clearTimers() { clearInterval(timer); clearTimeout(deadline); }
child.on('error', () => { clearTimers(); console.error('Could not start whisper-server. Install it with brew install whisper.cpp.'); process.exitCode = 1; });
child.on('exit', code => { clearTimers(); if (!ready && !stopping) console.error('Whisper failed to start. Check that port 8178 is free and the model is valid.'); process.exitCode = stopping ? 0 : code || (ready ? 0 : 1); });
for (const event of ['SIGINT', 'SIGTERM']) process.on(event, () => { stopping = true; clearTimers(); child.kill('SIGTERM'); });
