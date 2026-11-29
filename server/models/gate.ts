import type { HistoryEntry, ModelUse } from "../../shared/schema.ts";
import { GATE_QUESTION, GATE_SYSTEM, gateState, gateUserText } from "../prompts.ts";
import { complete, modelFor } from "./bedrock.ts";

export type GateWord = "YES" | "NO" | "STOP";

export async function gateDecision(history: HistoryEntry[], utterance: string, signal: AbortSignal): Promise<{ word: GateWord; use: ModelUse }> {
  const model = modelFor("gate");
  const t0 = Date.now();
  if (!model.includes("/")) {
    const r = await complete("gate", { system: GATE_SYSTEM, parts: [{ type: "text", text: gateUserText(history, utterance) }], maxTokens: 5, signal });
    const w = r.text.replace(/^\W+/, "").slice(0, 4).toUpperCase();
    return { word: w.startsWith("YES") ? "YES" : w.startsWith("STOP") ? "STOP" : "NO", use: r.use };
  }
  const res = await fetch("https://openrouter.ai/api/alpha/decisions", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ model, state: gateState(history, utterance), questions: { action: GATE_QUESTION }, provider: { data_collection: "deny" } }),
    signal,
  });
  if (!res.ok) {
    console.warn(`[gate] decision model HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    throw new Error(`decision model unavailable (HTTP ${res.status})`);
  }
  let d: { answers?: Record<string, { type?: unknown; choice?: unknown }> };
  try {
    d = await res.json();
  } catch {
    throw new Error("decision model gave an unreadable answer");
  }
  const a = d && typeof d === "object" ? d.answers?.action : undefined;
  const choice = a && a.type === "choice" && typeof a.choice === "string" ? a.choice.toUpperCase() : null;
  if (choice !== "YES" && choice !== "NO" && choice !== "STOP") throw new Error("decision model gave no valid answer");
  return { word: choice, use: { role: "gate", model, ms: Date.now() - t0 } };
}
