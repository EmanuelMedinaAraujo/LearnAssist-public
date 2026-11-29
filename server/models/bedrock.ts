import { ConverseCommand, ConverseStreamCommand, type ContentBlock, type Message } from "@aws-sdk/client-bedrock-runtime";
import type { ModelUse } from "../../shared/schema.ts";
import { bedrockClient } from "../aws.ts";

export type LlmRole = "gate" | "tutor" | "pointer";

const DEFAULT: Record<LlmRole, string> = {
  gate: "typesafe/jev-1.14",
  tutor: "eu.anthropic.claude-haiku-5-5",
  pointer: "eu.anthropic.claude-haiku-5-5",
};
export const modelFor = (role: LlmRole) => process.env[`${role.toUpperCase()}_MODEL`] || DEFAULT[role];

const isClaude = (model: string) => model.includes("anthropic.");

function extra(role: LlmRole, model: string, effort?: string): { inferenceConfig?: { temperature: number }; additionalModelRequestFields?: Record<string, DocumentType> } {
  if (!isClaude(model)) return { inferenceConfig: { temperature: 0 } };
  const fields: Record<string, DocumentType> = role === "tutor" ? { output_config: { effort: effort || process.env.TUTOR_EFFORT || "low" } } : { thinking: { type: "disabled" } };
  return { additionalModelRequestFields: fields };
}
type DocumentType = string | number | boolean | null | DocumentType[] | { [k: string]: DocumentType };

export type Part = { type: "text"; text: string } | { type: "image"; data: string };
const content = (parts: Part[]): ContentBlock[] => parts.map((p) => (p.type === "text" ? { text: p.text } : { image: { format: "jpeg", source: { bytes: Buffer.from(p.data, "base64") } } }));

export interface ToolSpec {
  name: string;
  description: string;
  schema: Record<string, unknown>;
}

export interface ToolCall {
  tool: string;
  input: unknown;
}

const toolSettings = (tools?: ToolSpec[]) =>
  tools?.length ? { toolConfig: { tools: tools.map((t) => ({ toolSpec: { name: t.name, description: t.description, inputSchema: { json: t.schema as DocumentType } } })) } } : {};

export async function complete(role: LlmRole, o: { system: string; parts: Part[]; maxTokens: number; signal?: AbortSignal; tools?: ToolSpec[] }): Promise<{ text: string; calls: ToolCall[]; use: ModelUse }> {
  const model = modelFor(role);
  const t0 = Date.now();
  const x = extra(role, model);
  const res = await bedrockClient().send(
    new ConverseCommand({
      modelId: model,
      system: [{ text: o.system }],
      messages: [{ role: "user", content: content(o.parts) }] satisfies Message[],
      ...toolSettings(o.tools),
      ...x,
      inferenceConfig: { maxTokens: o.maxTokens, ...x.inferenceConfig },
    }),
    { abortSignal: o.signal ?? AbortSignal.timeout(8_000) },
  );
  const text = (res.output?.message?.content ?? []).map((b) => b.text ?? "").join("");
  const calls = (res.output?.message?.content ?? []).flatMap((b) => (b.toolUse ? [{ tool: b.toolUse.name ?? "", input: b.toolUse.input }] : []));
  return { text, calls, use: { role, model, ms: Date.now() - t0 } };
}

const cachedSystem = (system: string) => (process.env.CACHE_PROMPT === "0" ? [{ text: system }] : [{ text: system }, { cachePoint: { type: "default" as const } }]);

interface Block {
  text: string;
  thought: string;
  signature: string;
  redacted?: Uint8Array;
  tool?: { toolUseId: string; name: string; input: string };
}

const MAX_ROUNDS = 3;

function parseInput(json: string): DocumentType {
  try {
    return JSON.parse(json || "{}");
  } catch {
    return {};
  }
}

function replay(b: Block): ContentBlock | null {
  if (b.tool) return { toolUse: { toolUseId: b.tool.toolUseId, name: b.tool.name, input: parseInput(b.tool.input) } };
  if (b.redacted) return { reasoningContent: { redactedContent: b.redacted } };
  if (b.signature) return { reasoningContent: { reasoningText: { text: b.thought, signature: b.signature } } };
  return b.text ? { text: b.text } : null;
}

export async function* stream(
  role: LlmRole,
  o: { system: string; parts: Part[]; maxTokens: number; signal: AbortSignal; use: { current?: ModelUse }; tools?: ToolSpec[]; effort?: string },
): AsyncGenerator<string | ToolCall> {
  const model = modelFor(role);
  const t0 = Date.now();
  const x = extra(role, model, o.effort);
  const signal = AbortSignal.any([o.signal, AbortSignal.timeout(45_000)]);
  const messages: Message[] = [{ role: "user", content: content(o.parts) }];
  const tokens = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
  let spoke = false;
  for (let round = 1; ; round++) {
    const res = await bedrockClient().send(
      new ConverseStreamCommand({
        modelId: model,
        system: cachedSystem(o.system),
        messages,
        ...toolSettings(o.tools),
        ...x,
        inferenceConfig: { maxTokens: o.maxTokens, ...x.inferenceConfig },
      }),
      { abortSignal: signal },
    );
    const blocks = new Map<number, Block>();
    const block = (i = 0) => blocks.get(i) ?? blocks.set(i, { text: "", thought: "", signature: "" }).get(i)!;
    for await (const ev of res.stream ?? []) {
      const start = ev.contentBlockStart?.start?.toolUse;
      if (start) block(ev.contentBlockStart!.contentBlockIndex).tool = { toolUseId: start.toolUseId!, name: start.name!, input: "" };
      const d = ev.contentBlockDelta?.delta;
      if (d) {
        const b = block(ev.contentBlockDelta!.contentBlockIndex);
        if (d.text) {
          b.text += d.text;
          spoke = true;
          yield d.text;
        }
        if (d.toolUse && b.tool) b.tool.input += d.toolUse.input ?? "";
        if (d.reasoningContent?.text) b.thought += d.reasoningContent.text;
        if (d.reasoningContent?.signature) b.signature += d.reasoningContent.signature;
        if (d.reasoningContent?.redactedContent) b.redacted = Buffer.concat([b.redacted ?? new Uint8Array(), d.reasoningContent.redactedContent]);
      }
      if (ev.contentBlockStop) {
        const tool = blocks.get(ev.contentBlockStop.contentBlockIndex ?? 0)?.tool;
        if (tool) yield { tool: tool.name, input: parseInput(tool.input) };
      }
      const u = ev.metadata?.usage;
      if (u) {
        tokens.input += u.inputTokens ?? 0;
        tokens.cacheRead += u.cacheReadInputTokens ?? 0;
        tokens.cacheWrite += u.cacheWriteInputTokens ?? 0;
        tokens.output += u.outputTokens ?? 0;
      }
    }
    if (spoke || round >= MAX_ROUNDS || ![...blocks.values()].some((b) => b.tool)) break;
    const sorted = [...blocks].sort(([a], [b]) => a - b).map(([, b]) => b);
    messages.push(
      { role: "assistant", content: sorted.map(replay).filter((b) => b !== null) },
      { role: "user", content: sorted.flatMap((b) => (b.tool ? [{ toolResult: { toolUseId: b.tool.toolUseId, content: [{ text: "Noted. Now say your spoken reply to the student, without calling more tools." }] } }] : [])) },
    );
  }
  o.use.current = { role, model, ms: Date.now() - t0, tokens };
}
