import { FEEDBACK_MAX_REQUEST_BYTES, FEEDBACK_MAX_TURN_IMAGE_BYTES, FEEDBACK_MAX_TURNS, type FeedbackTurn } from "../../shared/feedback.ts";

const FEEDBACK_FORM_OVERHEAD_BYTES = 32 * 1024;
const jpegBytes = (image: string) => (image.length / 4) * 3 - (image.endsWith("==") ? 2 : image.endsWith("=") ? 1 : 0);

function selectTurns(captures: FeedbackTurn<string>[], budget: number) {
  const images = new Map<string, { id: number; jpeg: string }>();
  const turns: FeedbackTurn<number>[] = [];
  for (const capture of captures.slice(-FEEDBACK_MAX_TURNS).reverse()) {
    const added = [...new Set([capture.page_image, capture.focus_image])].filter((jpeg): jpeg is string => !!jpeg && !images.has(jpeg));
    const bytes = added.reduce((sum, jpeg) => sum + jpegBytes(jpeg), 0);
    if (bytes > budget) continue;
    budget -= bytes;
    for (const jpeg of added) images.set(jpeg, { id: images.size, jpeg });
    turns.push({
      ...capture,
      page_image: images.get(capture.page_image)!.id,
      focus_image: capture.focus_image ? images.get(capture.focus_image)!.id : null,
    });
  }
  return { turns: turns.reverse(), images: [...images.values()].map(({ jpeg }) => jpeg) };
}

export function rememberTurn(captures: FeedbackTurn<string>[], capture: FeedbackTurn<string>) {
  if (!capture.page_image) return captures;
  const recent = [...captures.filter((previous) => previous.turn !== capture.turn), capture];
  const { turns, images } = selectTurns(recent, FEEDBACK_MAX_TURN_IMAGE_BYTES);
  return turns.map((turn) => ({
    ...turn,
    page_image: images[turn.page_image],
    focus_image: turn.focus_image === null ? null : images[turn.focus_image],
  }));
}

function jpegBlob(jpeg: string) {
  const decoded = atob(jpeg);
  const bytes = new Uint8Array(decoded.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = decoded.charCodeAt(i);
  return new Blob([bytes], { type: "image/jpeg" });
}

export function feedbackBody(report: Record<string, unknown>, page: string | null, captures: FeedbackTurn<string>[]) {
  const form = new FormData();
  const pageImage = page ? jpegBlob(page) : null;
  const reportBytes = new Blob([JSON.stringify(report)]).size;
  const budget = FEEDBACK_MAX_REQUEST_BYTES - reportBytes - (pageImage?.size ?? 0) - FEEDBACK_FORM_OVERHEAD_BYTES;
  const { turns, images } = selectTurns(captures, Math.min(budget, FEEDBACK_MAX_TURN_IMAGE_BYTES));
  form.set("report", JSON.stringify({ ...report, turn_snapshots: turns }));
  if (pageImage) form.set("page_image", pageImage, "page.jpg");
  for (const jpeg of images) form.append("turn_images", jpegBlob(jpeg), "turn.jpg");
  return form;
}
