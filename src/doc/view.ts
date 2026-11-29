export interface Span {
  top: number;
  bottom: number;
}

export function shownShare(page: Span | null | undefined, view: Span): number {
  if (!page) return 0;
  const height = Math.min(page.bottom - page.top, view.bottom - view.top);
  if (height <= 0) return 0;
  return Math.max(0, Math.min(page.bottom, view.bottom) - Math.max(page.top, view.top)) / height;
}

export function lookingAt<P extends { id: number }>(pages: P[], spans: (Span | null | undefined)[], view: Span, active: number): P | undefined {
  const shown = pages.map((_, i) => shownShare(spans[i], view));
  const most = Math.max(...shown);
  const tied = pages.filter((_, i) => shown[i] > most - 0.01);
  return tied.find((p) => p.id === active) ?? tied[0];
}
