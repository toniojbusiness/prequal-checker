// The relay's client (src/shared/relayClient.ts), the computer's and the phone's: it connects with
// a new ticket each time, passes on the frames it can read, sends a keepalive, connects again after
// a drop waiting longer each time it fails, waits to be started again with nothing to listen for,
// and stops for good when stopped.
import assert from "node:assert/strict";
import { test } from "node:test";
import { frameOf, KEEPALIVE_MS, RelayClient, type RelayFrame, RETRY_MS, type Socket } from "../src/shared/relayClient";

/** Sockets and timers a test runs by hand. */
function world(tickets: Array<string | null | Error>) {
  const sockets: Array<Socket & { url: string; sent: string[]; open(): void; drop(): void; message(data: string): void }> = [];
  const timers: Array<{ run: () => void; ms: number; done: boolean }> = [];
  const frames: RelayFrame[] = [];
  const online: boolean[] = [];
  let asked = 0;
  const client = new RelayClient({
    ticket: async () => {
      const next = tickets[Math.min(asked++, tickets.length - 1)]!;
      if (next instanceof Error) throw next;
      return next;
    },
    onFrame: (frame) => frames.push(frame),
    onOnline: (on) => online.push(on),
    socket: (url) => {
      const socket = {
        url,
        sent: [] as string[],
        readyState: 0,
        onopen: null as Socket["onopen"],
        onclose: null as Socket["onclose"],
        onerror: null as Socket["onerror"],
        onmessage: null as Socket["onmessage"],
        send(data: string) {
          this.sent.push(data);
        },
        close() {
          this.readyState = 3;
        },
        open() {
          this.readyState = 1;
          this.onopen?.({});
        },
        drop() {
          this.readyState = 3;
          this.onclose?.({});
        },
        message(data: string) {
          this.onmessage?.({ data });
        },
      };
      sockets.push(socket);
      return socket;
    },
    setTimeout: (run, ms) => {
      const timer = { run, ms, done: false };
      timers.push(timer);
      return timer;
    },
    clearTimeout: (timer) => void ((timer as { done: boolean }).done = true),
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  /** Runs the next timer not run or cleared: its wait, ms. */
  const next = async () => {
    await settle();
    const timer = timers.find((t) => !t.done)!;
    timer.done = true;
    timer.run();
    await settle();
    return timer.ms;
  };
  return { client, sockets, timers, frames, online, settle, next, asked: () => asked };
}

test("frames are read as the relay posts them, and anything else is let go", () => {
  assert.deepEqual(frameOf('{"type":"box","pairId":"p","box":"b"}'), { type: "box", pairId: "p", box: "b" });
  assert.deepEqual(frameOf('{"type":"presence","pairId":"p","side":"phone","online":true}'), { type: "presence", pairId: "p", side: "phone", online: true });
  assert.deepEqual(frameOf('{"type":"unpaired","pairId":"p"}'), { type: "unpaired", pairId: "p" });
  assert.deepEqual(frameOf('{"type":"ended","reason":"account_deleted"}'), { type: "ended", reason: "account_deleted" });
  for (const bad of ["nope", '{"type":"ended","reason":"other"}', "null", '{"type":"box","pairId":"p"}', '{"type":"presence","pairId":"p","side":"x","online":true}', '{"message":"Forbidden"}', 7]) assert.equal(frameOf(bad), null, String(bad));
});

test("it connects with a ticket, passes frames on, and sends a keepalive every few minutes", async () => {
  const w = world(["wss://relay/live?ticket=a"]);
  w.client.start();
  await w.settle();
  assert.equal(w.sockets[0]!.url, "wss://relay/live?ticket=a");
  w.sockets[0]!.open();
  assert.ok(w.client.connected());
  assert.deepEqual(w.online, [true]);
  w.sockets[0]!.message('{"type":"box","pairId":"p","box":"b"}');
  w.sockets[0]!.message("garbage");
  assert.deepEqual(w.frames, [{ type: "box", pairId: "p", box: "b" }]);
  assert.equal(await w.next(), KEEPALIVE_MS);
  assert.deepEqual(w.sockets[0]!.sent, ['{"action":"ping"}']);
});

test("dropped, it connects again with a new ticket, waiting longer after each failure", async () => {
  const w = world([new Error("offline"), new Error("offline"), "wss://relay/live?ticket=b", "wss://relay/live?ticket=c"]);
  w.client.start();
  assert.equal(await w.next(), RETRY_MS[0]);
  assert.equal(await w.next(), RETRY_MS[1]);
  assert.equal(w.sockets[0]!.url, "wss://relay/live?ticket=b");
  w.sockets[0]!.open();
  // A drop after it was connected: back at the first wait.
  w.sockets[0]!.drop();
  assert.deepEqual(w.online, [true, false]);
  assert.equal(await w.next(), RETRY_MS[0]);
  assert.equal(w.sockets[1]!.url, "wss://relay/live?ticket=c");
});

test("with nothing to listen for it waits to be started again; stopped, it connects no more", async () => {
  const w = world([null, "wss://relay/live?ticket=d"]);
  w.client.start();
  await w.settle();
  assert.equal(w.sockets.length, 0);
  assert.equal(w.timers.filter((t) => !t.done).length, 0);
  w.client.start();
  await w.settle();
  w.sockets[0]!.open();
  w.client.stop();
  assert.ok(!w.client.connected());
  w.sockets[0]!.drop();
  await w.settle();
  assert.equal(w.timers.filter((t) => !t.done).length, 0, "no reconnect after a stop");
  assert.equal(w.sockets.length, 1);
});
