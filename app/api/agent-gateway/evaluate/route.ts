import { NextResponse } from "next/server";
import { enforceRequestRateLimit, getRequestAddress, RateLimitExceeded } from "@/lib/rate-limit";
import { evaluateExternalAgentRequest, type ExternalAgentActionInput } from "@/lib/external-agent-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 16_384) return NextResponse.json({ error: "Request is too large." }, { status: 413, headers: { "Cache-Control": "no-store" } });
  let text = "";
  const reader = request.body?.getReader();
  if (!reader) return NextResponse.json({ error: "Request body is required." }, { status: 400 });
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 16_384) { await reader.cancel(); return NextResponse.json({ error: "Request is too large." }, { status: 413, headers: { "Cache-Control": "no-store" } }); }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch { return NextResponse.json({ error: "Request could not be read." }, { status: 400 }); }
  finally { reader.releaseLock(); }
  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  let body: unknown;
  try { body = JSON.parse(text); } catch { return NextResponse.json({ error: "Request must be valid JSON." }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((key) => !["requestId", "action", "toolName", "arguments", "target"].includes(key))) return NextResponse.json({ error: "Request shape is invalid." }, { status: 400 });
  try { await enforceRequestRateLimit("agent.gateway", `${token || await getRequestAddress()}`, 60, 3600, 60); }
  catch (error) { if (error instanceof RateLimitExceeded) return NextResponse.json({ error: error.message }, { status: 429, headers: { "Cache-Control": "no-store" } }); return NextResponse.json({ error: "Gateway is unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } }); }
  try {
    const result = await evaluateExternalAgentRequest(token, body as ExternalAgentActionInput);
    return NextResponse.json(result.ok ? result : { error: result.message }, { status: result.status, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" } });
  } catch { return NextResponse.json({ error: "Gateway could not evaluate the request." }, { status: 503, headers: { "Cache-Control": "no-store" } }); }
}
