import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import type { Context } from "hono";
import { FEEDBACK_MAX_TURN_IMAGE_BYTES, FEEDBACK_MAX_TURNS, type FeedbackTurn } from "../shared/feedback.ts";
import { models } from "./pipeline.ts";

const FEEDBACK_FIELDS = ["note", "history", "events", "voice", "lang", "layout", "long_task_tutor", "page_url", "user_agent", "client_time"] as const;

function isJpeg(image: Buffer) {
  return image.length > 100 && image[0] === 0xff && image[1] === 0xd8 && image.at(-2) === 0xff && image.at(-1) === 0xd9;
}

function legacyPage(value: unknown) {
  if (typeof value !== "string" || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const image = Buffer.from(value, "base64");
  return isJpeg(image) ? image : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isTurnId(value: unknown): value is number | string {
  return typeof value === "number" ? Number.isSafeInteger(value) && value > 0 : typeof value === "string" && /^typed-\d{1,16}$/.test(value);
}

function readTurns(value: unknown, images: Buffer[]) {
  if (!Array.isArray(value) || value.length > FEEDBACK_MAX_TURNS) return null;
  const turns: FeedbackTurn<Buffer>[] = [];
  const seen = new Set<number | string>();
  const imageAt = (ref: unknown) => typeof ref === "number" && Number.isInteger(ref) && ref >= 0 ? images[ref] : undefined;
  for (const entry of value) {
    if (!isRecord(entry)) return null;
    const { turn, captured_at, page_number, focus_kind } = entry;
    if (!isTurnId(turn) || seen.has(turn)) return null;
    if (typeof captured_at !== "string" || captured_at.length > 32 || !Number.isFinite(Date.parse(captured_at))) return null;
    if (typeof page_number !== "number" || !Number.isSafeInteger(page_number) || page_number < 1) return null;
    if (focus_kind !== "none" && focus_kind !== "pointer" && focus_kind !== "recent_ink") return null;
    const page_image = imageAt(entry.page_image);
    const focus_image = entry.focus_image === null ? null : imageAt(entry.focus_image);
    if (!page_image || focus_image === undefined) return null;
    seen.add(turn);
    turns.push({ turn, captured_at, page_number, focus_kind, page_image, focus_image });
  }
  return turns;
}

export async function saveFeedback(c: Context) {
  const multipart = c.req.header("content-type")?.startsWith("multipart/form-data");
  let form: FormData | undefined;
  let report: unknown;
  try {
    if (multipart) {
      form = await c.req.formData();
      const metadata = form.get("report");
      if (typeof metadata !== "string") return c.json({ error: "expected a report" }, 400);
      report = JSON.parse(metadata);
    } else report = await c.req.json();
  } catch {
    return c.json({ error: multipart ? "bad feedback form" : "bad json" }, 400);
  }
  if (!isRecord(report)) return c.json({ error: "expected an object" }, 400);

  let page = form ? null : legacyPage(report.page_image);
  let turns: FeedbackTurn<Buffer>[] = [];
  if (form) {
    const files = form.getAll("turn_images");
    if (files.length > FEEDBACK_MAX_TURNS * 2) return c.json({ error: "too many turn images" }, 400);
    const images: Buffer[] = [];
    let bytes = 0;
    for (const file of files) {
      if (typeof file === "string") return c.json({ error: "expected a turn image file" }, 400);
      bytes += file.size;
      if (bytes > FEEDBACK_MAX_TURN_IMAGE_BYTES) return c.json({ error: "turn images too large" }, 413);
      const image = Buffer.from(await file.arrayBuffer());
      if (!isJpeg(image)) return c.json({ error: "expected a JPEG turn image" }, 400);
      images.push(image);
    }
    const parsedTurns = readTurns(report.turn_snapshots, images);
    if (!parsedTurns) return c.json({ error: "invalid turn snapshots" }, 400);
    turns = parsedTurns;
    const file = form.get("page_image");
    page = file && typeof file !== "string" ? Buffer.from(await file.arrayBuffer()) : null;
    if (page && !isJpeg(page)) page = null;
  }

  const savedAt = new Date().toISOString();
  const name = `${savedAt.replace(/[:.]/g, "-")}-${randomUUID()}`;
  const images: { file: string; bytes: Buffer }[] = [];
  const pageFile = page ? `${name}.jpg` : null;
  if (pageFile && page) images.push({ file: pageFile, bytes: page });
  const filename = (bytes: Buffer) => {
    const existing = images.find((image) => image.bytes.equals(bytes));
    if (existing) return existing.file;
    const file = `${name}-turn-${images.length + 1}.jpg`;
    images.push({ file, bytes });
    return file;
  };
  const turnSnapshots = turns.map(({ page_image, focus_image, ...capture }) => ({
    ...capture,
    page_image: filename(page_image),
    focus_image: focus_image ? filename(focus_image) : null,
  }));
  const kept = Object.fromEntries(FEEDBACK_FIELDS.filter((k) => k in report).map((k) => [k, report[k]]));
  const file = `feedback/${name}.json`;
  const temporary = `${file}.tmp`;
  await mkdir("feedback", { recursive: true });
  try {
    for (const image of images) await writeFile(`feedback/${image.file}`, image.bytes);
    await writeFile(temporary, JSON.stringify({ saved_at: savedAt, models: models(), page_image: pageFile, turn_snapshots: turnSnapshots, ...kept }, null, 2));
    await rename(temporary, file);
  } catch (error) {
    await Promise.allSettled([temporary, ...images.map((image) => `feedback/${image.file}`)].map((path) => rm(path, { force: true })));
    throw error;
  }
  console.log(`[feedback] saved ${file}`);
  return c.json({ ok: true, file });
}
