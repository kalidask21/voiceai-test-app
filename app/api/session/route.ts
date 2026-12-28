// The previous cloud Realtime endpoint is deliberately disabled for local-first mode.
export async function POST() {
  return Response.json({ error: "Cloud voice sessions are disabled. Use the local interview interface." }, { status: 410, headers: { "Cache-Control": "no-store" } });
}
