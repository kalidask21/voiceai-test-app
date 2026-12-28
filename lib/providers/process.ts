import { spawn } from "node:child_process";

// No shell interpolation: transcripts and paths are passed as data.
export function runProcess(binary: string, args: string[], input?: Buffer | string, signal?: AbortSignal, timeoutMs = 20_000): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ["pipe", "pipe", "pipe"], signal });
    const chunks: Buffer[] = [];
    let size = 0;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => { size += chunk.length; if (size > 20 * 1024 * 1024) child.kill("SIGKILL"); else chunks.push(chunk); });
    // Consume stderr without logging audio content or transcripts.
    child.stderr.resume();
    child.stdin.on("error", () => {});
    child.on("error", () => { clearTimeout(timer); reject(new Error(`Could not run ${binary.split("/").at(-1)}. Check local installation and permissions.`)); });
    child.on("close", code => {
      clearTimeout(timer);
      if (code !== 0 || size > 20 * 1024 * 1024) reject(new Error(timedOut ? "Local audio processing timed out." : "Local audio processing failed. Check the input or installed voice."));
      else resolve(Buffer.concat(chunks));
    });
    child.stdin.end(input);
  });
}
export const ffmpegPath = () => process.env.FFMPEG_PATH || "/opt/homebrew/bin/ffmpeg";
