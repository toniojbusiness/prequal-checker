/**
 * A connection to the phone relay (docs/aws-architecture.md, "The phone companion, as built"), the
 * computer's (the main process) and the phone app's alike: it connects with a ticket asked for each
 * time (a route signed in with the side's own token gives one), listens for the frames the backend
 * posts down it, sends a keepalive every few minutes (the relay closes a connection idle for 10), and
 * connects again after a drop, waiting longer each time it fails, until it is stopped. It sends
 * nothing else: what a side says goes by HTTPS.
 */

/** What the relay posts down a connection (backend/src/lib/relay.ts, Frame). */
export type RelayFrame =
  | { type: "box"; pairId: string; box: string }
  | { type: "presence"; pairId: string; side: "computer" | "phone"; online: boolean }
  | { type: "unpaired"; pairId: string }
  | { type: "ended"; reason: "account_deleted" };

/** A frame as received, checked: null for anything else. */
export function frameOf(data: unknown): RelayFrame | null {
  if (typeof data !== "string") return null;
  let frame: Record<string, unknown>;
  try {
    frame = JSON.parse(data) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (frame?.type === "ended" && frame.reason === "account_deleted") return { type: "ended", reason: "account_deleted" };
  if (!frame || typeof frame.pairId !== "string") return null;
  if (frame.type === "box" && typeof frame.box === "string") return { type: "box", pairId: frame.pairId, box: frame.box };
  if (frame.type === "presence" && (frame.side === "computer" || frame.side === "phone") && typeof frame.online === "boolean") return { type: "presence", pairId: frame.pairId, side: frame.side, online: frame.online };
  if (frame.type === "unpaired") return { type: "unpaired", pairId: frame.pairId };
  return null;
}

/** How often a keepalive goes: well inside the relay's 10 idle minutes. */
export const KEEPALIVE_MS = 4 * 60_000;
/** The waits before connecting again, one after another, then the last for as long as it fails. */
export const RETRY_MS = [1_000, 3_000, 10_000, 30_000, 60_000];

/** The part of a WebSocket the client uses: the platform's own (Node's, a browser's), or a test's. */
export interface Socket {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number): void;
  onopen: ((event: unknown) => void) | null;
  onclose: ((event: unknown) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
}

export interface RelayOptions {
  /** The relay's address with a new ticket, or null where there is nothing to listen for (no pair): it then waits to be started again. Throws where it couldn't ask. */
  ticket(): Promise<string | null>;
  onFrame(frame: RelayFrame): void;
  /** Told as the connection opens and as it drops. */
  onOnline?(online: boolean): void;
  socket?: (url: string) => Socket;
  /** Timers: the platform's, or a test's. */
  setTimeout?: (run: () => void, ms: number) => unknown;
  clearTimeout?: (timer: unknown) => void;
}

const OPEN = 1;

export class RelayClient {
  private socket: Socket | null = null;
  private running = false;
  private failures = 0;
  private retry: unknown = null;
  private keepalive: unknown = null;
  private online = false;
  /** Bumped by each start and stop: a connection of an earlier one is let go as it comes. */
  private round = 0;

  constructor(private readonly options: RelayOptions) {}

  /** Whether it is connected now. */
  connected(): boolean {
    return this.online;
  }

  /** Connects, and stays connected until stopped: a start while it is running does nothing. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.failures = 0;
    this.round++;
    void this.connect(this.round);
  }

  /** Connects again at once: after a sign-in, or once the backend has something new to listen for (a phone paired). */
  restart(): void {
    this.stop();
    this.start();
  }

  /** Closes the connection, and connects no more until started again. */
  stop(): void {
    this.running = false;
    this.round++;
    this.clear();
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onclose = null;
      socket.onmessage = null;
      socket.close(1000);
    }
    this.went();
  }

  private clear(): void {
    const clear = this.options.clearTimeout ?? ((timer: unknown) => clearTimeout(timer as ReturnType<typeof setTimeout>));
    if (this.retry) clear(this.retry);
    if (this.keepalive) clear(this.keepalive);
    this.retry = null;
    this.keepalive = null;
  }

  private later(run: () => void, ms: number): unknown {
    return (this.options.setTimeout ?? ((r: () => void, m: number) => setTimeout(r, m)))(run, ms);
  }

  private went(): void {
    if (!this.online) return;
    this.online = false;
    this.options.onOnline?.(false);
  }

  private async connect(round: number): Promise<void> {
    let url: string | null;
    try {
      url = await this.options.ticket();
    } catch {
      return this.again(round);
    }
    if (round !== this.round) return;
    if (!url) {
      // Nothing to listen for: started again once there is.
      this.running = false;
      return;
    }
    const socket = (this.options.socket ?? ((u: string) => new WebSocket(u) as unknown as Socket))(url);
    this.socket = socket;
    socket.onopen = () => {
      if (round !== this.round) return socket.close(1000);
      this.failures = 0;
      this.online = true;
      this.options.onOnline?.(true);
      this.ping(round);
    };
    socket.onmessage = (event) => {
      const frame = frameOf(event.data);
      if (frame && round === this.round) this.options.onFrame(frame);
    };
    socket.onerror = () => undefined;
    socket.onclose = () => {
      if (this.socket === socket) this.socket = null;
      if (round !== this.round) return;
      this.clear();
      this.went();
      this.again(round);
    };
  }

  private ping(round: number): void {
    this.keepalive = this.later(() => {
      if (round !== this.round || this.socket?.readyState !== OPEN) return;
      this.socket.send(JSON.stringify({ action: "ping" }));
      this.ping(round);
    }, KEEPALIVE_MS);
  }

  private again(round: number): void {
    if (!this.running || round !== this.round) return;
    const wait = RETRY_MS[Math.min(this.failures, RETRY_MS.length - 1)]!;
    this.failures++;
    this.retry = this.later(() => {
      this.retry = null;
      if (round === this.round) void this.connect(round);
    }, wait);
  }
}
