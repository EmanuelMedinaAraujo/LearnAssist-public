import type { Lang, ListenClientMessage, ListenServerMessage, TurnContext } from "../../shared/schema.ts";

let lastTurn = 0;

export class ListenSocket {
  private ws: WebSocket | null = null;
  private closed = false;
  private open: Promise<void> | null = null;
  private live = new Set<number>();
  private owner = new Map<number, WebSocket>();

  constructor(
    private onEvent: (e: ListenServerMessage) => void,
    private onError: (message: string) => void,
    private onOpen?: () => void,
    private onClosed?: (turns: number[]) => void,
  ) {}

  connect(): Promise<void> {
    this.closed = false;
    if (this.open) return this.open;
    const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/listen`;
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    this.open = new Promise((resolve, reject) => {
      ws.onopen = () => {
        resolve();
        this.onOpen?.();
      };
      ws.onerror = () => (this.closed ? resolve() : reject(new Error("Could not connect to the LearnAssist server.")));
    });
    ws.onmessage = (m) => {
      let e: ListenServerMessage;
      try {
        e = JSON.parse(String(m.data)) as ListenServerMessage;
      } catch (err) {
        return console.warn("bad server message", err);
      }
      if (e.type === "done") {
        this.owner.delete(e.turn);
        this.live.delete(e.turn);
      }
      this.onEvent(e);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.open = null;
      const lost = [...this.live];
      this.live.clear();
      this.owner.clear();
      this.onClosed?.(lost);
      if (!this.closed) {
        this.onError("Lost the connection to the server. Reconnecting…");
        setTimeout(() => !this.closed && this.connect().catch(() => {}), 1000);
      }
    };
    this.open.catch(() => {});
    return this.open;
  }

  close() {
    this.closed = true;
    const ws = this.ws;
    if (ws) ws.onclose = null;
    ws?.close();
    this.ws = null;
    this.open = null;
  }

  private send(m: ListenClientMessage) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  start(lang: Lang, pcm: Int16Array): number | null {
    if (this.ws?.readyState !== WebSocket.OPEN) return null;
    const turn = ++lastTurn;
    this.owner.set(turn, this.ws);
    this.live.add(turn);
    this.send({ type: "start", turn, lang });
    this.audio(turn, pcm);
    return turn;
  }

  private mine(turn: number) {
    const ws = this.owner.get(turn);
    return ws && ws === this.ws && ws.readyState === WebSocket.OPEN ? ws : null;
  }

  audio(turn: number, pcm: Int16Array) {
    if (pcm.length) this.mine(turn)?.send(new Int16Array(pcm));
  }

  end(turn: number, context: TurnContext): boolean {
    const ws = this.mine(turn);
    this.owner.delete(turn);
    if (!ws) {
      this.live.delete(turn);
      return false;
    }
    ws.send(JSON.stringify({ type: "end", turn, context } satisfies ListenClientMessage));
    return true;
  }

  cancel(turn: number) {
    if (this.mine(turn)) this.send({ type: "cancel", turn });
    this.owner.delete(turn);
    this.live.delete(turn);
  }

  abort(turn: number) {
    this.send({ type: "abort", turn });
  }
}
