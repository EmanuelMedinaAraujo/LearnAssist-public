type IOSTouch = Touch & { touchType?: "stylus" | "direct" };
const isStylus = (t: Touch) => (t as IOSTouch).touchType === "stylus";

const INTERACTIVE = "button, label, input, select, textarea, a[href], summary, [role='button'], [role='menuitem'], [contenteditable='true']";

export function isInteractive(target: EventTarget | null): boolean {
  const el = target as { closest?: (sel: string) => unknown } | null;
  return !!el && typeof el.closest === "function" && !!el.closest(INTERACTIVE);
}

export function shouldCancelTouch(type: string, touches: ArrayLike<Touch>, target: EventTarget | null): boolean {
  if (!Array.from(touches).some(isStylus)) return false;
  if (type === "touchmove") return true;
  return !isInteractive(target);
}

let installed = false;

export function installTouchGuards(doc: Document = document): () => void {
  if (installed) return () => {};
  installed = true;
  const onTouch = (e: TouchEvent) => {
    if (e.cancelable && shouldCancelTouch(e.type, e.changedTouches, e.target)) e.preventDefault();
  };
  const prevent = (e: Event) => e.preventDefault();
  const opts = { passive: false, capture: true } as const;
  const touchTypes = ["touchstart", "touchmove", "touchend"] as const;
  const otherTypes = ["selectstart", "contextmenu", "dragstart", "gesturestart", "gesturechange"] as const;
  for (const t of touchTypes) doc.addEventListener(t, onTouch, opts);
  for (const t of otherTypes) doc.addEventListener(t, prevent, opts);
  return () => {
    installed = false;
    for (const t of touchTypes) doc.removeEventListener(t, onTouch, opts);
    for (const t of otherTypes) doc.removeEventListener(t, prevent, opts);
  };
}

export const PALM_AFTER_PEN_MS = 400;
export const PALM_CONTACT_PX = 80;

export class PalmGuard {
  private pens = new Set<number>();
  private lastPenUp = -Infinity;
  private penUsed = false;

  penDown(id: number) {
    this.pens.add(id);
    this.penUsed = true;
  }

  penUp(id: number, now = Date.now()) {
    if (this.pens.delete(id)) this.lastPenUp = now;
  }

  get penActive() {
    return this.pens.size > 0;
  }

  ignoreTouch(width = 0, height = 0) {
    return this.penActive || (this.penUsed && Math.max(width, height) > PALM_CONTACT_PX);
  }

  tapAllowed(start: number) {
    return !this.penActive && start - this.lastPenUp > PALM_AFTER_PEN_MS;
  }
}

export const palm = new PalmGuard();
