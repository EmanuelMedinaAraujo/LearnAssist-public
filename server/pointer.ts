import type { HistoryEntry, LongTaskFocus, ModelUse, PageLine } from "../shared/schema.ts";
import { pointTool } from "./annotate.ts";
import { complete, type ToolCall } from "./models/bedrock.ts";
import { POINTER_SYSTEM, pointerUserText } from "./prompts.ts";

export async function pickLines(o: { page_image: string; lines: PageLine[]; history: HistoryEntry[]; utterance: string; reply: string; exercise?: number; focus?: { position: LongTaskFocus; image: string | null }; term: boolean; signal: AbortSignal }): Promise<{ calls: ToolCall[]; use: ModelUse }> {
  const { calls, use } = await complete("pointer", {
    system: POINTER_SYSTEM,
    parts: [
      { type: "image", data: o.page_image },
      ...(o.focus?.image ? [{ type: "image" as const, data: o.focus.image }] : []),
      { type: "text", text: pointerUserText(o) },
    ],
    maxTokens: 300,
    tools: [pointTool(o.lines, o.term)],
    signal: o.signal,
  });
  return { calls, use };
}
