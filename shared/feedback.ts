import type { FocusKind } from "./schema.ts";

export const FEEDBACK_MAX_REQUEST_BYTES = 8 * 1024 * 1024;
export const FEEDBACK_MAX_TURN_IMAGE_BYTES = 6 * 1024 * 1024;
export const FEEDBACK_MAX_TURNS = 12;

export interface FeedbackTurn<Image> {
  turn: number | string;
  captured_at: string;
  page_number: number;
  focus_kind: FocusKind;
  page_image: Image;
  focus_image: Image | null;
}
