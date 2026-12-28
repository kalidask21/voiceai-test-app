import { NextRequest } from "next/server";
import { recognition } from "../../../lib/interview/runtime";
import { failure, guard, ownerOf, readBody, reply } from "../../../lib/http";
import { InterviewError } from "../../../lib/interview/service";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  try {
    guard(request);
    if (!ownerOf(request)) throw new InterviewError("Start an interview first.", 401);
    const type = request.headers.get("content-type")?.split(";")[0];
    if (!["audio/webm", "audio/mp4", "audio/ogg", "audio/wav", "audio/mpeg"].includes(type || "")) throw new InterviewError("Unsupported microphone audio format.");
    const bytes = await readBody(request, 10 * 1024 * 1024);
    if (bytes.byteLength < 100) throw new InterviewError("Recording is empty. Try again.");
    return reply(await recognition.transcribe(Buffer.from(bytes), request.signal));
  } catch (error) { return failure(error); }
}
