export type Lang = "en" | "de" | "fr";
export type FocusKind = "pointer" | "recent_ink" | "none";
export type LongTaskFocus = { x: number; y: number };
export type LongTaskCrop = { kind: Exclude<FocusKind, "none">; image: string };

export interface HistoryEntry {
  role: "student" | "tutor";
  text: string;
  addressed?: boolean;
  interrupted?: boolean;
  wrote?: string;
}

export interface PageLine {
  id: string;
  kind: "printed" | "written" | "tutor";
  box: [left: number, top: number, right: number, bottom: number];
  text?: string;
}

export type Annotation = { type: "mark"; line: string; style: "circle"; target?: PageLine["box"] } | { type: "write"; after: string; text: string };

export interface PageSnapshot {
  page_image: string;
  focus_image: string | null;
  focus_kind: FocusKind;
  page_number: number;
}

export interface TurnContext extends PageSnapshot {
  lang: Lang;
  voice: string;
  history: HistoryEntry[];
  folder_id?: string;
  long_task_tutor?: boolean;
  long_task_image?: string;
  long_task_focus?: LongTaskFocus;
  long_task_crop?: LongTaskCrop;
  lines?: PageLine[];
}

export interface TurnRequest extends TurnContext {
  utterance: string;
  typed: boolean;
}

export interface SourceHit {
  doc_id: string;
  source: string;
  page: number;
  title: string;
  excerpt: string;
}

export type Role = "stt" | "gate" | "length" | "tutor" | "pointer" | "tts";
export interface ModelUse {
  role: Role;
  model: string;
  ms: number;
  tokens?: { input: number; cacheRead: number; cacheWrite: number; output: number };
}

export interface VoiceOption {
  id: string;
  name: string;
  lang: Lang;
  locale: string;
  engine: "generative" | "neural";
  gender: string;
}

const isPercentage = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 100;

export function validLongTaskFields(c: { long_task_tutor?: unknown; long_task_image?: unknown; long_task_focus?: unknown; long_task_crop?: unknown }): boolean {
  const focus = c.long_task_focus;
  const crop = c.long_task_crop;
  return (
    (c.long_task_tutor === undefined || typeof c.long_task_tutor === "boolean") &&
    (c.long_task_image === undefined || typeof c.long_task_image === "string") &&
    (focus === undefined || (typeof focus === "object" && focus !== null && "x" in focus && "y" in focus && isPercentage(focus.x) && isPercentage(focus.y))) &&
    (crop === undefined || (
      focus !== undefined && typeof crop === "object" && crop !== null &&
      "kind" in crop && (crop.kind === "pointer" || crop.kind === "recent_ink") &&
      "image" in crop && typeof crop.image === "string" && crop.image.length > 0
    ))
  );
}

export const DEFAULT_VOICE: Record<Lang, string> = { en: "Ruth:generative", de: "Vicki:generative", fr: "Lea:generative" };

export type ListenClientMessage =
  | { type: "start"; turn: number; lang: Lang }
  | { type: "end"; turn: number; context: TurnContext }
  | { type: "cancel"; turn: number }
  | { type: "abort"; turn: number };

export type ListenServerMessage = TurnEvent & { turn: number };

export type TurnEvent =
  | { type: "partial"; text: string }
  | { type: "transcript"; text: string; ms: number }
  | { type: "gate"; respond: boolean; stop?: boolean; source: "model" | "heuristic" | "typed" | "superseded"; use?: ModelUse }
  | { type: "long_task_clear_focus" }
  | { type: "ack"; text: string; mime: string; data: string }
  | { type: "sentence"; seq: number; text: string }
  | { type: "audio"; seq: number; mime: string; data: string; use: ModelUse }
  | { type: "reply"; text: string; uses: ModelUse[] }
  | Annotation
  | { type: "error"; message: string }
  | { type: "sources"; hits: SourceHit[]; ms: number }
  | { type: "done"; total_ms: number; marks?: Record<string, number> };
