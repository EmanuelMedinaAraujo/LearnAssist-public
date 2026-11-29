import type { TurnEvent, TurnRequest } from "../../shared/schema.ts";

export async function* streamTurn(req: TurnRequest, signal?: AbortSignal, onSent?: (request: TurnRequest) => void): AsyncGenerator<TurnEvent> {
  const pending = fetch("/api/turn", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(req), signal });
  onSent?.(req);
  const res = await pending;
  if (!res.ok || !res.body) {
    let msg = `HTTP ${res.status}`;
    try {
      msg = (await res.json()).error ?? msg;
    } catch {
    }
    throw new Error(msg);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) yield JSON.parse(line) as TurnEvent;
    }
  }
  if (buf.trim()) yield JSON.parse(buf) as TurnEvent;
}

export function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
