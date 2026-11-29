import { BedrockRuntimeClient, ConverseCommand, InvokeModelCommand, type ContentBlock } from "@aws-sdk/client-bedrock-runtime";
import { REGION, bedrockClient } from "../aws.ts";

const EMBED_MODEL = "eu.cohere.embed-v4:0";
const RERANK_MODEL = "cohere.rerank-v3-5:0";
const CAPTION_MODEL = "eu.amazon.nova-pro-v1:0";

let testClient: BedrockRuntimeClient | undefined;
const client = () =>
  process.env.BEDROCK_BASE_URL
    ? (testClient ??= new BedrockRuntimeClient({ region: REGION, endpoint: process.env.BEDROCK_BASE_URL, credentials: { accessKeyId: "test", secretAccessKey: "test" } }))
    : bedrockClient();

const within = (timeoutMs: number, signal?: AbortSignal) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs));

async function invoke(model: string, body: unknown, timeoutMs: number, signal?: AbortSignal): Promise<any> {
  const res = await client().send(
    new InvokeModelCommand({ modelId: model, contentType: "application/json", accept: "application/json", body: new TextEncoder().encode(JSON.stringify(body)) }),
    { abortSignal: within(timeoutMs, signal) },
  );
  return JSON.parse(new TextDecoder().decode(res.body));
}

async function converse(o: { system: string; content: ContentBlock[]; maxTokens: number; timeoutMs: number; model?: string }): Promise<string> {
  const res = await client().send(
    new ConverseCommand({
      modelId: o.model ?? CAPTION_MODEL,
      system: [{ text: o.system }],
      messages: [{ role: "user", content: o.content }],
      inferenceConfig: { maxTokens: o.maxTokens, ...((o.model ?? CAPTION_MODEL).includes("anthropic.") ? {} : { temperature: 0 }) },
    }),
    { abortSignal: AbortSignal.timeout(o.timeoutMs) },
  );
  return (res.output?.message?.content ?? []).map((b) => b.text ?? "").join(" ").trim();
}

export type EmbedInput = { text: string; image?: string };

export async function embed(inputs: EmbedInput[], kind: "query" | "passage", signal?: AbortSignal): Promise<number[][]> {
  const vectors: number[][] = [];
  for (let i = 0; i < inputs.length; i += 96) {
    const out = await invoke(
      EMBED_MODEL,
      {
        input_type: kind === "query" ? "search_query" : "search_document",
        inputs: inputs.slice(i, i + 96).map((x) => ({
          content: [{ type: "text", text: x.text.slice(0, 8_000) }, ...(x.image ? [{ type: "image_url", image_url: { url: `data:image/jpeg;base64,${x.image}` } }] : [])],
        })),
        embedding_types: ["float"],
        output_dimension: 1024,
      },
      20_000,
      signal,
    );
    vectors.push(...(Array.isArray(out.embeddings) ? out.embeddings : out.embeddings?.float));
  }
  if (vectors.length !== inputs.length) throw new Error(`embedding returned ${vectors.length} vectors for ${inputs.length} inputs`);
  return vectors;
}

export async function rerank(query: string, documents: string[], topN: number, signal?: AbortSignal): Promise<{ index: number; score: number }[]> {
  const out = await invoke(RERANK_MODEL, { query, documents, top_n: Math.min(topN, documents.length), api_version: 2 }, 10_000, signal);
  return (out.results ?? []).map((r: { index: number; relevance_score: number }) => ({ index: r.index, score: r.relevance_score }));
}

export const READ_MODEL = () => process.env.READ_MODEL || CAPTION_MODEL;

export async function readPage(jpeg: string, model = READ_MODEL()): Promise<{ title: string; text: string; figure: string }> {
  const out = await converse({
    model,
    system:
      "You read pages of lecture material for a search index: slides, scanned handwritten notes, whiteboard photos. " +
      'Return JSON only: {"title": "...", "text": "...", "figure": "..."}. ' +
      '"title": the heading of the page as written (empty string if there is none). ' +
      '"text": every word written or printed on the page, in reading order, headings first, in the original language; ' +
      "write formulas in plain text (x^2, sqrt(x), integral from a to b of f(x) dx); mark nothing as uncertain, just give your best reading. " +
      '"figure": two or three sentences describing any drawing, graph or diagram (what it shows, important points, labels, shading) and the math idea it illustrates; empty string if there is none.',
    content: [{ image: { format: "jpeg", source: { bytes: Buffer.from(jpeg, "base64") } } }, { text: "Read this page." }],
    maxTokens: 4_000,
    timeoutMs: 90_000,
  });
  const json = out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1);
  const r = JSON.parse(json) as { title?: unknown; text?: unknown; figure?: unknown };
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  return { title: str(r.title), text: str(r.text), figure: str(r.figure) };
}

export async function labelFolder(contents: string): Promise<string> {
  const text = await converse({
    system:
      "You write the subtitle shown under a folder of lecture material in a student's file browser. " +
      "Group the contents into 2 to 4 broad themes and name them in at most 8 words in total, " +
      'e.g. "Linear systems, eigenvalues, interpolation and quadrature". Do not list every document. ' +
      "Write it in the language most of the material is in. Do not repeat the folder name. No quotes, no trailing period, nothing else.",
    content: [{ text: contents }],
    maxTokens: 60,
    timeoutMs: 20_000,
  });
  const label = text
    .split("\n")[0]
    .replace(/^\s*(subtitle|untertitel)\s*:\s*/i, "")
    .replace(/^["'„“»]+|["'“”«]+$/g, "")
    .replace(/\.\s*$/, "")
    .trim();
  return shorten(label, 80);
}

export interface SlideForContext {
  id: number;
  page: number;
  title: string;
  text: string;
}

export async function describeSlides(docName: string, outline: string[], slides: SlideForContext[]): Promise<Map<number, string>> {
  const text = await converse({
    system:
      "You index lecture slides for a search engine that students query in their own words, in English or German. " +
      'For every item you get, return JSON only: [{"id": <number>, "about": "...", "questions": ["...", "...", "..."]}]. ' +
      '"about": one or two plain sentences in English saying what the slide teaches: name the concept with everyday words and synonyms ' +
      "(a parabola is a U-shaped curve, the vertex is where it turns around) and say in words what its formulas mean. " +
      '"questions": three short questions a first-year student might ask whose answer is on this slide, phrased the way students talk, ' +
      "mostly without the slide's technical terms. If the slide is not in English, add the same three questions in the slide's language. " +
      "No markdown, nothing but the JSON array.",
    content: [
      {
        text: `Document: ${docName}\nAll slide titles: ${outline.join(" | ").slice(0, 2_000)}\n\n${slides.map((s) => `--- id ${s.id} (page ${s.page}): ${s.title}\n${s.text.slice(0, 1_500)}`).join("\n\n")}`,
      },
    ],
    maxTokens: 400 * slides.length,
    timeoutMs: 60_000,
  });
  const json = text.slice(text.indexOf("["), text.lastIndexOf("]") + 1);
  const out = new Map<number, string>();
  const rows: unknown = JSON.parse(json);
  if (!Array.isArray(rows)) return out;
  for (const r of rows as { id?: unknown; about?: unknown; questions?: unknown }[]) {
    if (typeof r?.id !== "number") continue;
    const questions = Array.isArray(r.questions) ? r.questions.filter((q): q is string => typeof q === "string") : [];
    const text = [typeof r.about === "string" ? r.about : "", ...questions].filter(Boolean).join(" ");
    if (text) out.set(r.id, text);
  }
  return out;
}

export function shorten(s: string, max: number): string {
  if (s.length <= max) return s;
  const head = s.slice(0, max);
  const cut = head.lastIndexOf(",") > max / 2 ? head.lastIndexOf(",") : head.lastIndexOf(" ");
  return `${head.slice(0, cut > 0 ? cut : max).trim()}…`;
}
