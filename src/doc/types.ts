export type Tool = "pen" | "pointer" | "eraser";

export type InkPoint = [x: number, y: number, pressure: number];

export interface Stroke {
  id: string;
  page: number;
  tool: "pen" | "pointer" | "tutor";
  color: string;
  size: number;
  points: InkPoint[];
  t: number;
  text?: string;
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface PageMeta {
  id: number;
  source: number | null;
  width: number;
  height: number;
  text?: (Box & { text: string })[];
}

export interface DocState {
  name: string;
  pdfBytes: Uint8Array | null;
  pages: PageMeta[];
  strokes: Stroke[];
}

export const POINTER_COLOR = "#e0119d";
export const TUTOR_COLOR = "#0b7a4b";
export const TUTOR_FONT = '"Noteworthy", "Bradley Hand", "Segoe Print", "Comic Sans MS", cursive';
export const PEN_COLORS = ["#1b1f3b", "#1f5fd1", "#c62828"];

export const A4: { width: number; height: number } = { width: 595.28, height: 841.89 };
