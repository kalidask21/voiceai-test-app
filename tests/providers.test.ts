import test from "node:test";
import assert from "node:assert/strict";
import { OllamaProvider, modelName } from "../lib/providers/ollama";
import type { ModelRequest } from "../lib/providers/contracts";
const request: ModelRequest = { role: "interviewer", system: "Choose a question", input: "test", schema: { type: "object" }, maxTokens: 20 };
const tags = () => Response.json({ models: [{ name: modelName() }] });

test("unavailable local service rejects instead of substituting a cloud provider", async t => {
  const mock = t.mock.method(globalThis, "fetch", async () => { throw new Error("Connection refused"); });
  await assert.rejects(new OllamaProvider().generate(request)); assert.equal(mock.mock.calls.length, 1);
});
test("cloud-backed local model aliases are rejected before chat inference", async t => {
  const mock = t.mock.method(globalThis, "fetch", async () => Response.json({ models: [{ name: modelName(), remote_host: "https://ollama.com" }] }));
  await assert.rejects(new OllamaProvider().generate(request), /Cloud-backed/); assert.equal(mock.mock.calls.length, 1);
});
test("timed-out model requests fail with a retryable message", async t => {
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).endsWith("/api/tags")) return tags();
    return new Promise<Response>((_, reject) => {
      const onAbort = () => reject(new Error("aborted"));
      if (init?.signal?.aborted) onAbort(); else init?.signal?.addEventListener("abort", onAbort, { once: true });
    });
  });
  // Keep a referenced timer alive because AbortSignal.timeout uses an unreferenced timer.
  const keepAlive = setTimeout(() => {}, 1000);
  try { await assert.rejects(new OllamaProvider(15).generate(request), /timed out or was interrupted/); }
  finally { clearTimeout(keepAlive); }
});
test("malformed model output is never forwarded to the interviewer", async t => {
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request) => String(url).endsWith("/api/tags") ? tags() : Response.json({ message: { content: "not JSON" } }));
  await assert.rejects(new OllamaProvider().generate(request), /invalid structured response/);
});
