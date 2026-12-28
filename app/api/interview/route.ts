import { NextRequest } from "next/server";
import { interviews } from "../../../lib/interview/runtime";
import { InterviewError } from "../../../lib/interview/service";
import { failure, guard, newOwner, ownerOf, readJson, reply } from "../../../lib/http";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  try {
    guard(request);
    const data = await readJson(request);
    if (!data || typeof data !== "object") throw new InterviewError("Invalid request.");
    const owner = ownerOf(request) || newOwner();
    if (data.action === "start") {
      if (!["junior", "intermediate", "senior"].includes(data.level as string)) throw new InterviewError("Choose a valid interview level.");
      return reply(interviews.start(owner, data.level as "junior" | "intermediate" | "senior"), owner);
    }
    if (typeof data.id !== "string") throw new InterviewError("Interview ID is required.");
    switch (data.action) {
      case "answer":
        if (typeof data.text !== "string" || typeof data.expectedTurnId !== "string") throw new InterviewError("An answer and current turn ID are required.");
        return reply(await interviews.answer(data.id, owner, data.text, data.expectedTurnId, request.signal));
      case "read": return reply(interviews.read(data.id, owner));
      case "end": return reply(interviews.end(data.id, owner));
      case "evaluate": return reply(await interviews.evaluate(data.id, owner, request.signal));
      case "forget": interviews.forget(data.id, owner); return reply({ forgotten: true });
      default: throw new InterviewError("Unknown interview action.");
    }
  } catch (error) { return failure(error); }
}
