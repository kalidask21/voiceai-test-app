import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { InterviewError } from "./interview/service";
export function guard(request: NextRequest) {
  const host = request.headers.get("host") || "";
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host)) throw new InterviewError("This prototype accepts local requests only.", 403);
  if (request.method !== "GET") {
    const origin = request.headers.get("origin");
    let valid = false;
    try { const url = new URL(origin || ""); valid = url.host === host && url.protocol === request.nextUrl.protocol; } catch {}
    if (!valid) throw new InterviewError("Unexpected request origin.", 403);
  }
}
export function ownerOf(request: NextRequest) { return request.cookies.get("interview_owner")?.value; }
export function newOwner() { return randomUUID(); }
export function reply(data: unknown, owner?: string) {
  const response = NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  if (owner) response.cookies.set("interview_owner", owner, { httpOnly: true, sameSite: "strict", path: "/", maxAge: 3600, secure: false });
  return response;
}
export function failure(error: unknown) {
  const status = error instanceof Error && error.name === "InterviewError" && "status" in error && typeof error.status === "number" && error.status >= 400 && error.status <= 599 ? error.status : 503;
  return NextResponse.json({ error: error instanceof Error ? error.message : "Local interview request failed." }, { status, headers: { "Cache-Control": "no-store" } });
}
export async function readBody(request: NextRequest, maxBytes: number): Promise<Uint8Array> {
  if (Number(request.headers.get("content-length")) > maxBytes) throw new InterviewError("Request is too large.", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new InterviewError("Request body is required.");
  const chunks: Uint8Array[] = []; let length = 0;
  while (true) {
    const next = await reader.read(); if (next.done) break;
    length += next.value.length;
    if (length > maxBytes) { await reader.cancel(); throw new InterviewError("Request is too large.", 413); }
    chunks.push(next.value);
  }
  const result = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}
export async function readJson(request: NextRequest) {
  try {
    const value = JSON.parse(new TextDecoder().decode(await readBody(request, 16_000)));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new InterviewError("A JSON object is required.");
    return value as Record<string, unknown>;
  }
  catch (error) { if (error instanceof InterviewError) throw error; throw new InterviewError("Invalid JSON body."); }
}
