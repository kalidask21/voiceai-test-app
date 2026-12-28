import { NextRequest } from "next/server";
import { interviews, speech } from "../../../lib/interview/runtime";
import { failure, guard, ownerOf, readJson } from "../../../lib/http";
import { InterviewError } from "../../../lib/interview/service";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  try {
    guard(request);
    const data = await readJson(request);
    const owner = ownerOf(request);
    if (!owner || typeof data.id !== "string" || typeof data.turnId !== "string") throw new InterviewError("Interview and turn are required.");
    const session = interviews.read(data.id, owner);
    const turn = session.turns.find(t => t.id === data.turnId && t.role === "interviewer");
    if (!turn) throw new InterviewError("Interviewer turn not found.", 404);
    const result = await speech.synthesize(turn.text, request.signal);
    return new Response(new Uint8Array(result.audio), { headers: { "Content-Type": result.contentType, "Cache-Control": "no-store", "X-Synthesis-Ms": String(result.durationMs) } });
  } catch (error) { return failure(error); }
}
