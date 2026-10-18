import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { removeHandler } from "../src/handlers/devicesRemove.ts";
import { appPairingAnswerHandler } from "../src/handlers/phoneAppPairingAnswer.ts";
import { appPairingGetHandler } from "../src/handlers/phoneAppPairingGet.ts";
import { appSendHandler } from "../src/handlers/phoneAppSend.ts";
import { appTicketHandler } from "../src/handlers/phoneAppTicket.ts";
import { appUnpairHandler } from "../src/handlers/phoneAppUnpair.ts";
import { pairingCancelHandler } from "../src/handlers/phonePairingCancel.ts";
import { pairingGetHandler } from "../src/handlers/phonePairingGet.ts";
import { pairingStartHandler } from "../src/handlers/phonePairingStart.ts";
import { pairsCreateHandler } from "../src/handlers/phonePairsCreate.ts";
import { pairsListHandler } from "../src/handlers/phonePairsList.ts";
import { pairsRemoveHandler } from "../src/handlers/phonePairsRemove.ts";
import { connectHandler } from "../src/handlers/relayConnect.ts";
import { disconnectHandler } from "../src/handlers/relayDisconnect.ts";
import { relaySendHandler } from "../src/handlers/relaySend.ts";
import { relayTicketHandler } from "../src/handlers/relayTicket.ts";
import { logger } from "../src/lib/log.ts";
import { LIMITS, PHONES_PER_COMPUTER, tablePhones, ticketHash } from "../src/lib/phones.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { signedIn } from "./events.ts";
import { memoryPhones, memoryRelay } from "./phoneFakes.ts";

// The phone companion's routes (docs/api-contract.md): a computer's pairing offer, the phone's
// answer, the pair made of it; the relay's tickets, connections and presence; messages relayed each
// way, sealed (the backend reads only whose they are), to the other side's connections alone; the
// limits; unpairing from either side; and the checks each side's routes make.

const A = "0c000000-0000-4000-8000-00000000000c";
const B = "0d000000-0000-4000-8000-00000000000d";
const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const OTHER = "1b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const COMPUTER_KEY = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
const OTHER_KEY = "us-east-1_aaaaaaaa-0000-4000-8000-000000000003";
const PHONE_KEY = "us-east-1_bbbbbbbb-0000-4000-8000-000000000002";
const SECOND_PHONE = "us-east-1_cccccccc-0000-4000-8000-000000000004";
const RELAY_URL = "wss://relay.example/live";
const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });
const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const b64 = (bytes: number) => randomBytes(bytes).toString("base64url");
const pairId = () => b64(16);
const key = () => b64(65);
const proof = () => b64(32);
const box = () => b64(120);

async function setUp(start = new Date("2026-10-18T12:00:00Z")) {
  const memory = memoryAccounts();
  for (const userId of [A, B]) {
    await memory.accounts.acceptTerms(userId, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
    memory.put(`USER#${userId}`, "SUBSCRIPTION", { status: "ACTIVE", plan: "pro" });
    memory.put(`USER#${userId}`, `DEVICE#${INSTALLATION}`, { installationId: INSTALLATION, status: "ACTIVE", cognitoDeviceKey: COMPUTER_KEY, label: "SAMS-MAC", platform: "darwin" });
    memory.put(`USER#${userId}`, `DEVICE#${OTHER}`, { installationId: OTHER, status: "ACTIVE", cognitoDeviceKey: OTHER_KEY, label: "WORK-PC", platform: "win32" });
  }
  const store = memoryPhones();
  const relay = memoryRelay();
  let now = start;
  const options = { now: () => now, phones: () => store.phones, relay: () => relay.relay, relayUrl: () => RELAY_URL, log: quiet };
  const accounts = () => memory.accounts;
  const handlers = {
    start: pairingStartHandler(accounts, options),
    get: pairingGetHandler(accounts, options),
    cancel: pairingCancelHandler(accounts, options),
    create: pairsCreateHandler(accounts, options),
    list: pairsListHandler(accounts, options),
    remove: pairsRemoveHandler(accounts, options),
    ticket: relayTicketHandler(accounts, options),
    send: relaySendHandler(accounts, options),
    appPairing: appPairingGetHandler(accounts, options),
    appAnswer: appPairingAnswerHandler(accounts, options),
    appUnpair: appUnpairHandler(accounts, options),
    appTicket: appTicketHandler(accounts, options),
    appSend: appSendHandler(accounts, options),
    connect: connectHandler(accounts, options),
    disconnect: disconnectHandler(options),
    removeDevice: removeHandler(accounts, { ...options, users: { forgetDevice: async () => undefined } }),
  };
  /** The computer `installation` of account `userId`, signed in as its device. */
  const computer = (userId = A, installation = INSTALLATION, deviceKey = installation === INSTALLATION ? COMPUTER_KEY : OTHER_KEY) => {
    const claims = { sub: userId, token_use: "access", username: userId, device_key: deviceKey };
    const request = (route: string, payload?: unknown) => signedIn(route, claims, { headers: { "x-installation-id": installation }, ...(payload === undefined ? {} : { body: JSON.stringify(payload) }) });
    return {
      start: (payload: unknown) => handlers.start(request("POST /phone/pairing", payload)),
      get: () => handlers.get(request("GET /phone/pairing")),
      cancel: () => handlers.cancel(request("DELETE /phone/pairing")),
      create: (id: string) => handlers.create(request("POST /phone/pairs", { pairId: id })),
      list: () => handlers.list(request("GET /phone/pairs")),
      remove: (id: string) => handlers.remove({ ...request("DELETE /phone/pairs/{pairId}"), pathParameters: { pairId: id } }),
      ticket: () => handlers.ticket(request("POST /phone/relay/ticket")),
      send: (payload: unknown) => handlers.send(request("POST /phone/relay/send", payload)),
    };
  };
  /** A phone signed in to account `userId` with the phone app, as the Cognito device `deviceKey`. */
  const phone = (userId = A, deviceKey = PHONE_KEY) => {
    const claims = { sub: userId, token_use: "access", username: userId, device_key: deviceKey, client_id: "phone-client" };
    const request = (route: string, payload?: unknown) => signedIn(route, claims, payload === undefined ? {} : { body: JSON.stringify(payload) });
    return {
      pairing: () => handlers.appPairing(request("GET /phone/app/pairing")),
      answer: (payload: unknown) => handlers.appAnswer(request("POST /phone/app/pairing", payload)),
      unpair: () => handlers.appUnpair(request("DELETE /phone/app/pair")),
      ticket: () => handlers.appTicket(request("POST /phone/app/ticket")),
      send: (payload: unknown) => handlers.appSend(request("POST /phone/app/send", payload)),
    };
  };
  /** Connects to the relay with the ticket in `url`, as connection `connectionId`. */
  const connect = (url: string, connectionId: string) =>
    handlers.connect({ requestContext: { requestId: "req-ws", routeKey: "$connect", connectionId }, queryStringParameters: { ticket: new URL(url).searchParams.get("ticket") ?? "" } });
  const disconnect = (connectionId: string) => handlers.disconnect({ requestContext: { requestId: "req-ws", routeKey: "$disconnect", connectionId } });
  /** A computer and a phone of account A paired, each connected to the relay. */
  const paired = async (deviceKey = PHONE_KEY, installation = INSTALLATION) => {
    const id = pairId();
    assert.equal((await computer(A, installation).start({ pairId: id, key: key(), proof: proof() })).statusCode, 201);
    assert.equal((await phone(A, deviceKey).answer({ pairId: id, key: key(), proof: proof(), label: "iPhone", platform: "ios" })).statusCode, 202);
    assert.equal((await computer(A, installation).create(id)).statusCode, 201);
    return id;
  };
  /** The computer `target` removed from account A's computers, from its other computer. */
  const removeDevice = (target: string) =>
    handlers.removeDevice({ ...signedIn("DELETE /devices/{installationId}", { sub: A, token_use: "access", username: A, device_key: OTHER_KEY }, { headers: { "x-installation-id": OTHER } }), pathParameters: { installationId: target } });
  return { memory, store, relay, computer, phone, connect, disconnect, paired, removeDevice, at: (date: Date) => void (now = date) };
}

test("a pairing: the computer's offer, the phone's answer, the computer's check of it, and the pair", async () => {
  const t = await setUp();
  const id = pairId();
  const computerKey = key();
  const computerProof = proof();
  const offered = await t.computer().start({ pairId: id, key: computerKey, proof: computerProof });
  assert.equal(offered.statusCode, 201);
  assert.deepEqual(body(offered), { pairing: { pairId: id, expiresAt: "2026-10-18T12:10:00Z" } });
  assert.equal(body(await t.computer().get()).pairing.phone, null, "not answered yet");

  // The phone reads it, to check the code typed on it, and answers.
  const read = await t.phone().pairing();
  assert.equal(read.statusCode, 200);
  assert.deepEqual(body(read), { pairing: { pairId: id, key: computerKey, proof: computerProof, computer: { label: "SAMS-MAC", platform: "darwin" }, expiresAt: "2026-10-18T12:10:00Z" } });
  const phoneKey = key();
  const phoneProof = proof();
  assert.equal((await t.phone().answer({ pairId: id, key: phoneKey, proof: phoneProof, label: "iPhone", platform: "ios" })).statusCode, 202);
  // Once: another phone of the account, or the same again, is refused.
  assert.equal((await t.phone(A, SECOND_PHONE).answer({ pairId: id, key: key(), proof: proof(), label: "Pixel", platform: "android" })).statusCode, 409);
  assert.equal((await t.phone(A, SECOND_PHONE).pairing()).statusCode, 409);

  const answered = body(await t.computer().get()).pairing;
  assert.deepEqual(answered.phone, { key: phoneKey, proof: phoneProof, label: "iPhone", platform: "ios", answeredAt: "2026-10-18T12:00:00Z" });
  // Another computer of the account can't finish or read this one's.
  assert.equal((await t.computer(A, OTHER).get()).statusCode, 404);
  assert.equal((await t.computer(A, OTHER).create(id)).statusCode, 404);

  const made = await t.computer().create(id);
  assert.equal(made.statusCode, 201);
  assert.deepEqual(body(made), { pair: { pairId: id, phone: { label: "iPhone", platform: "ios" }, pairedAt: "2026-10-18T12:00:00Z", online: false } });
  assert.equal((await t.computer().get()).statusCode, 404, "the offer is gone");
  assert.deepEqual(body(await t.computer().list()), { pairs: [{ pairId: id, phone: { label: "iPhone", platform: "ios" }, pairedAt: "2026-10-18T12:00:00Z", online: false }], max: PHONES_PER_COMPUTER });
  // Only this computer's: the other has none.
  assert.deepEqual(body(await t.computer(A, OTHER).list()).pairs, []);
  // Bound to the phone's sign-in: kept with its Cognito device.
  assert.equal((t.store.items(A).get(`PAIR#${id}`) as { phoneDeviceKey?: string }).phoneDeviceKey, PHONE_KEY);
});

test("an offer is the account's one, for 10 minutes, its bodies checked, and can be withdrawn", async () => {
  const t = await setUp();
  for (const bad of [{}, { pairId: "short", key: key(), proof: proof() }, { pairId: pairId(), key: "nope", proof: proof() }, { pairId: pairId(), key: key(), proof: "nope" }]) {
    assert.equal((await t.computer().start(bad)).statusCode, 400, JSON.stringify(bad));
  }
  const first = pairId();
  await t.computer().start({ pairId: first, key: key(), proof: proof() });
  // Another computer's offer takes its place.
  const second = pairId();
  await t.computer(A, OTHER).start({ pairId: second, key: key(), proof: proof() });
  assert.equal(body(await t.phone().pairing()).pairing.pairId, second);
  assert.equal((await t.computer().get()).statusCode, 404);
  // Withdrawn by its computer alone.
  await t.computer().cancel();
  assert.equal((await t.phone().pairing()).statusCode, 200);
  await t.computer(A, OTHER).cancel();
  assert.equal((await t.phone().pairing()).statusCode, 404);
  // Expired: 10 minutes on, nothing to read or answer.
  const third = pairId();
  await t.computer().start({ pairId: third, key: key(), proof: proof() });
  t.at(new Date("2026-10-18T12:10:00Z"));
  assert.equal((await t.phone().pairing()).statusCode, 404);
  assert.equal((await t.phone().answer({ pairId: third, key: key(), proof: proof(), label: "iPhone", platform: "ios" })).statusCode, 404);
  // Another account's phone never sees it.
  t.at(new Date("2026-10-18T12:00:00Z"));
  await t.computer().start({ pairId: third, key: key(), proof: proof() });
  assert.equal((await t.phone(B).pairing()).statusCode, 404);
});

test("a phone's answer is checked: its keys, its kind and platform", async () => {
  const t = await setUp();
  const id = pairId();
  await t.computer().start({ pairId: id, key: key(), proof: proof() });
  for (const bad of [
    { pairId: id, key: key(), proof: proof(), label: "", platform: "ios" },
    { pairId: id, key: key(), proof: proof(), label: "iPhone", platform: "iOS 17" },
    { pairId: id, key: "x", proof: proof(), label: "iPhone", platform: "ios" },
    { pairId: id, key: key(), proof: proof() },
  ]) {
    assert.equal((await t.phone().answer(bad)).statusCode, 400, JSON.stringify(bad));
  }
  assert.equal((await t.phone().answer({ pairId: pairId(), key: key(), proof: proof(), label: "iPhone", platform: "ios" })).statusCode, 404, "another pairing's id");
  // A label is trimmed of control characters and kept short.
  assert.equal((await t.phone().answer({ pairId: id, key: key(), proof: proof(), label: `  iPhone\u0007${"x".repeat(60)}`, platform: "ios" })).statusCode, 202);
  assert.equal(body(await t.computer().get()).pairing.phone.label.length, 40);
});

test("a phone pairs with one computer at a time: pairing it again undoes the first, whose computer is told", async () => {
  const t = await setUp();
  const first = await t.paired();
  const ticket = body(await t.computer().ticket()).relay.url;
  await t.connect(ticket, "computer-1");
  const second = await t.paired(PHONE_KEY, OTHER);
  assert.deepEqual(body(await t.computer().list()).pairs, []);
  assert.equal(body(await t.computer(A, OTHER).list()).pairs[0].pairId, second);
  assert.deepEqual(t.relay.frames("computer-1").at(-1), { type: "unpaired", pairId: first });
});

test("a computer has up to 5 phones paired", async () => {
  const t = await setUp();
  for (let i = 0; i < PHONES_PER_COMPUTER; i++) await t.paired(`us-east-1_dddddddd-0000-4000-8000-00000000000${i}`);
  const refused = await t.computer().start({ pairId: pairId(), key: key(), proof: proof() });
  assert.equal(refused.statusCode, 409);
  assert.equal(body(refused).error, "phones_full");
});

test("tickets: one connection each, within a minute, only for a side that has a pair", async () => {
  const t = await setUp();
  assert.equal(body(await t.computer().ticket()).error, "no_phones");
  assert.equal(body(await t.phone().ticket()).error, "not_paired");
  const id = await t.paired();
  const computerTicket = await t.computer().ticket();
  assert.equal(computerTicket.statusCode, 201);
  const url = body(computerTicket).relay.url as string;
  assert.match(url, /^wss:\/\/relay\.example\/live\?ticket=[A-Za-z0-9_-]{43}$/);
  assert.equal(body(computerTicket).relay.expiresAt, "2026-10-18T12:01:00Z");
  // The table keeps the ticket's hash, never the ticket.
  const token = new URL(url).searchParams.get("ticket")!;
  assert.ok(t.store.tickets.has(ticketHash(token)));
  assert.ok(![...t.store.tickets.keys()].includes(token));
  assert.equal((await t.connect(url, "computer-1")).statusCode, 200);
  assert.equal((await t.connect(url, "computer-2")).statusCode, 401, "a ticket connects once");
  assert.equal((await t.connect("wss://relay.example/live?ticket=nope", "x")).statusCode, 401);
  assert.equal((await t.connect("wss://relay.example/live", "x")).statusCode, 401);

  const phoneTicket = body(await t.phone().ticket());
  assert.deepEqual(phoneTicket.pair, { pairId: id, computer: { label: "SAMS-MAC", platform: "darwin" }, pairedAt: "2026-10-18T12:00:00Z", online: true });
  // A minute on, the ticket connects nothing.
  t.at(new Date("2026-10-18T12:01:00Z"));
  assert.equal((await t.connect(phoneTicket.relay.url, "phone-1")).statusCode, 401);
});

test("each side is told as the other connects and goes, and the computer's list says the phone is online", async () => {
  const t = await setUp();
  const id = await t.paired();
  await t.connect(body(await t.computer().ticket()).relay.url, "computer-1");
  await t.connect(body(await t.phone().ticket()).relay.url, "phone-1");
  assert.deepEqual(t.relay.frames("computer-1"), [{ type: "presence", pairId: id, side: "phone", online: true }]);
  assert.equal(body(await t.computer().list()).pairs[0].online, true);
  // A second tab of the phone app: the phone stays online as one goes.
  await t.connect(body(await t.phone().ticket()).relay.url, "phone-2");
  await t.disconnect("phone-1");
  assert.equal(t.relay.frames("computer-1").length, 2);
  await t.disconnect("phone-2");
  assert.deepEqual(t.relay.frames("computer-1").at(-1), { type: "presence", pairId: id, side: "phone", online: false });
  assert.equal(body(await t.computer().list()).pairs[0].online, false);
  // The computer going: its phone is told.
  await t.connect(body(await t.phone().ticket()).relay.url, "phone-3");
  assert.deepEqual(t.relay.frames("phone-3"), []);
  await t.disconnect("computer-1");
  assert.deepEqual(t.relay.frames("phone-3"), [{ type: "presence", pairId: id, side: "computer", online: false }]);
  assert.equal(body(await t.phone().ticket()).pair.online, false);
  // A connection never recorded has nothing to do.
  assert.equal((await t.disconnect("never")).statusCode, 200);
});

test("messages go to the other side's connections alone, never kept, and a connection gone is forgotten", async () => {
  const t = await setUp();
  const id = await t.paired();
  const other = await t.paired(SECOND_PHONE);
  await t.connect(body(await t.computer().ticket()).relay.url, "computer-1");
  await t.connect(body(await t.phone().ticket()).relay.url, "phone-1");
  await t.connect(body(await t.phone(A, SECOND_PHONE).ticket()).relay.url, "phone-other");
  const down = box();
  const sent = await t.computer().send({ pairId: id, box: down });
  assert.deepEqual(body(sent), { delivered: 1 });
  assert.deepEqual(t.relay.frames("phone-1"), [{ type: "box", pairId: id, box: down }]);
  assert.ok(!t.relay.frames("phone-other").some((f) => f.type === "box"), "the other phone's pair gets none");
  const up = box();
  assert.deepEqual(body(await t.phone().send({ box: up })), { delivered: 1 });
  assert.deepEqual(t.relay.frames("computer-1").at(-1), { type: "box", pairId: id, box: up });
  // Nothing of a message is kept.
  assert.ok(!JSON.stringify([...t.store.items(A).values()]).includes(down));
  // Another computer can't send to this one's phone, nor another account.
  assert.equal((await t.computer(A, OTHER).send({ pairId: id, box: box() })).statusCode, 404);
  assert.equal((await t.computer(B).send({ pairId: id, box: box() })).statusCode, 404);
  for (const bad of [{ pairId: id }, { pairId: id, box: "short" }, { pairId: "x", box: box() }]) assert.equal((await t.computer().send(bad)).statusCode, 400);
  // The phone not connected: delivered to none.
  t.relay.closed.add("phone-1");
  assert.deepEqual(body(await t.computer().send({ pairId: id, box: box() })), { delivered: 0 });
  assert.ok(!t.store.items(A).has("CONN#phone-1"), "a connection gone is forgotten");
  assert.ok(!t.store.pointers.has("phone-1"));
  assert.deepEqual(body(await t.computer().send({ pairId: other, box: box() })), { delivered: 1 });
});

test("each side's messages are limited a minute, each pair and side on its own", async () => {
  const t = await setUp();
  const id = await t.paired();
  for (let i = 0; i < LIMITS.send.max; i++) assert.equal((await t.computer().send({ pairId: id, box: box() })).statusCode, 200);
  const refused = await t.computer().send({ pairId: id, box: box() });
  assert.equal(refused.statusCode, 429);
  assert.deepEqual(body(refused).retryAt, "2026-10-18T12:01:00Z");
  assert.equal((await t.phone().send({ box: box() })).statusCode, 200, "the phone's own");
  t.at(new Date("2026-10-18T12:01:00Z"));
  assert.equal((await t.computer().send({ pairId: id, box: box() })).statusCode, 200);
});

test("pairing offers, a phone's looks at them and tickets are limited an hour", async () => {
  const t = await setUp();
  for (let i = 0; i < LIMITS.pairing.max; i++) assert.equal((await t.computer().start({ pairId: pairId(), key: key(), proof: proof() })).statusCode, 201);
  assert.equal((await t.computer().start({ pairId: pairId(), key: key(), proof: proof() })).statusCode, 429);
  for (let i = 0; i < LIMITS.phonePairing.max; i++) assert.equal((await t.phone().pairing()).statusCode, 200);
  assert.equal((await t.phone().pairing()).statusCode, 429);
});

test("unpairing from the computer tells the phone, closes its connections and ends its routes", async () => {
  const t = await setUp();
  const id = await t.paired();
  await t.connect(body(await t.phone().ticket()).relay.url, "phone-1");
  assert.equal((await t.computer(A, OTHER).remove(id)).statusCode, 404, "another computer's isn't its own");
  assert.equal((await t.computer().remove("x")).statusCode, 400);
  assert.equal((await t.computer().remove(id)).statusCode, 200);
  assert.deepEqual(t.relay.frames("phone-1"), [{ type: "unpaired", pairId: id }]);
  assert.ok(t.relay.closed.has("phone-1"));
  assert.ok(!t.store.items(A).has("CONN#phone-1"));
  assert.equal((await t.phone().ticket()).statusCode, 404);
  assert.equal((await t.phone().send({ box: box() })).statusCode, 404);
  assert.equal((await t.computer().remove(id)).statusCode, 404);
});

test("a computer removed from the account is cut off from its phones: its pairs undone, each phone told, and its connections closed", async () => {
  const t = await setUp();
  // Its two computers counted, as registering them would have.
  t.memory.put(`USER#${A}`, "ACCOUNT", { ...t.memory.item(`USER#${A}`, "ACCOUNT"), activeDevices: 2 });
  const id = await t.paired();
  const kept = await t.paired(PHONE_KEY.replace(/.$/, "9"), OTHER);
  await t.connect(body(await t.computer().ticket()).relay.url, "computer-1");
  await t.connect(body(await t.phone().ticket()).relay.url, "phone-1");
  assert.equal((await t.computer().start({ pairId: pairId(), key: key(), proof: proof() })).statusCode, 201);
  assert.equal((await t.removeDevice(INSTALLATION)).statusCode, 200);
  assert.deepEqual(t.relay.frames("phone-1"), [{ type: "unpaired", pairId: id }]);
  assert.deepEqual([...t.relay.closed].sort(), ["computer-1", "phone-1"]);
  const left = [...t.store.items(A).keys()];
  assert.deepEqual(left.filter((k) => /^(PAIR|PAIRING|CONN#)/.test(k)), [`PAIR#${kept}`], "only the other computer's pair is left, and no offer");
  assert.equal((await t.phone().ticket()).statusCode, 404);
});

test("a ticket given before the computer was removed, or the account deleted, doesn't connect", async () => {
  const t = await setUp();
  await t.paired();
  const computerTicket = body(await t.computer().ticket()).relay.url;
  const phoneTicket = body(await t.phone().ticket()).relay.url;
  const device = t.memory.item(`USER#${A}`, `DEVICE#${INSTALLATION}`)!;
  t.memory.put(`USER#${A}`, `DEVICE#${INSTALLATION}`, { ...device, status: "REMOVED", removedAt: "2026-10-18T12:00:00Z" });
  assert.equal((await t.connect(computerTicket, "computer-1")).statusCode, 401);
  t.memory.put(`USER#${A}`, "ACCOUNT", { deletedAt: "2026-10-18T12:00:00Z", signedOutAt: "2026-10-18T12:00:00Z" });
  assert.equal((await t.connect(phoneTicket, "phone-1")).statusCode, 401);
  assert.ok(![...t.store.items(A).keys()].some((k) => k.startsWith("CONN#")));
});

test("unpairing from the phone tells the computer and ends the pair", async () => {
  const t = await setUp();
  const id = await t.paired();
  await t.connect(body(await t.computer().ticket()).relay.url, "computer-1");
  await t.connect(body(await t.phone().ticket()).relay.url, "phone-1");
  assert.equal((await t.phone().unpair()).statusCode, 200);
  assert.deepEqual(t.relay.frames("computer-1").at(-1), { type: "unpaired", pairId: id });
  assert.ok(t.relay.closed.has("phone-1"));
  assert.deepEqual(body(await t.computer().list()).pairs, []);
  assert.equal((await t.phone().unpair()).statusCode, 404);
  assert.equal((await t.computer().send({ pairId: id, box: box() })).statusCode, 404);
});

test("the phone's routes: its account's checks, and a sign-in with a device, but no computer or session", async () => {
  const t = await setUp();
  const id = pairId();
  await t.computer().start({ pairId: id, key: key(), proof: proof() });
  // An account whose plan ended: refused, as any route that does something is.
  t.memory.put(`USER#${A}`, "SUBSCRIPTION", { status: "EXPIRED", plan: "pro" });
  const expired = await t.phone().pairing();
  assert.equal(expired.statusCode, 403);
  assert.equal(body(expired).error, "account_expired");
  t.memory.put(`USER#${A}`, "SUBSCRIPTION", { status: "ACTIVE", plan: "pro" });
  // A token with no device.
  const handler = appPairingGetHandler(() => t.memory.accounts, { now: () => new Date("2026-10-18T12:00:00Z"), phones: () => t.store.phones, log: quiet });
  const deviceless = await handler(signedIn("GET /phone/app/pairing", { sub: A, token_use: "access", username: A }));
  assert.equal(body(deviceless).error, "phone_device_required");
  // An ID token, or the account's password reset since the token was made.
  assert.equal((await handler(signedIn("GET /phone/app/pairing", { sub: A, token_use: "id", device_key: PHONE_KEY }))).statusCode, 401);
  t.memory.put(`USER#${A}`, "ACCOUNT", { signedOutAt: "2026-10-18T11:00:00Z" });
  const reset = await handler(signedIn("GET /phone/app/pairing", { sub: A, token_use: "access", username: A, device_key: PHONE_KEY, iat: Math.floor(Date.parse("2026-10-18T10:00:00Z") / 1000) }));
  assert.equal(body(reset).error, "signed_out");
});

test("the computer's routes need one of the account's active computers, not the session", async () => {
  const t = await setUp();
  // Another installation holds the session: no matter.
  t.memory.put(`USER#${A}`, "LEASE", { installationId: OTHER, sessionId: "s", acquiredAt: "2026-10-18T11:59:00Z", renewedAt: "2026-10-18T11:59:00Z", leaseUntil: "2026-10-18T12:04:00Z", expiresAt: 1 });
  assert.equal((await t.computer().start({ pairId: pairId(), key: key(), proof: proof() })).statusCode, 201);
  // A computer that isn't one of the account's.
  const stranger = await t.computer(A, "2b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b", "us-east-1_eeeeeeee-0000-4000-8000-000000000009").start({ pairId: pairId(), key: key(), proof: proof() });
  assert.equal(body(stranger).error, "device_unregistered");
});

test("tablePhones: an answer, a pair and a ticket on the conditions that make each once", async () => {
  const sent: Array<{ name: string; input: Record<string, unknown> }> = [];
  const phones = tablePhones("prequal-checker-test", {
    async send(command) {
      sent.push({ name: command.constructor.name, input: command.input as Record<string, unknown> });
      return {};
    },
  });
  const at = new Date("2026-10-18T12:00:00Z");
  await phones.answer(A, "p".repeat(22), { key: "k", proof: "p", label: "iPhone", platform: "ios", deviceKey: PHONE_KEY, answeredAt: "2026-10-18T12:00:00Z" }, at);
  assert.equal(sent[0]?.input.ConditionExpression, "pairId = :pair AND attribute_not_exists(phone) AND expiresAt > :now");
  await phones.pair(A, { pairId: "p".repeat(22), installationId: INSTALLATION, computer: {}, phone: { label: "iPhone", platform: "ios" }, phoneDeviceKey: PHONE_KEY, pairedAt: "2026-10-18T12:00:00Z" }, ["old".padEnd(22, "x")]);
  const items = (sent[1]?.input as { TransactItems: Array<Record<string, { Key?: unknown; ConditionExpression?: string }>> }).TransactItems;
  assert.equal(items[0]?.Delete?.ConditionExpression, "pairId = :pair AND attribute_exists(phone)");
  assert.equal(items[1]?.Put?.ConditionExpression, "attribute_not_exists(PK)");
  assert.deepEqual(items[2]?.Delete?.Key, { PK: `PHONE#${A}`, SK: `PAIR#${"old".padEnd(22, "x")}` });
  await phones.takeTicket("hash", at);
  assert.deepEqual(sent[2]?.input.Key, { PK: "TICKET#hash", SK: "TICKET" });
  assert.equal(sent[2]?.input.ConditionExpression, "expiresAt > :now");
  assert.equal(sent[2]?.input.ReturnValues, "ALL_OLD");
  // Counted, and a ticket's reference kept, apart from the partition each request reads.
  await phones.count(A, "send:x:phone", { index: 7, max: 240, expiresAt: 99 });
  assert.equal(sent[3]?.input.ConditionExpression, "attribute_not_exists(#count) OR #count < :max");
  assert.deepEqual(sent[3]?.input.Key, { PK: `PHONEUSE#${A}`, SK: "LIMIT#send:x:phone#7" });
  await phones.ticket("hash", { userId: A, side: "computer", installationId: INSTALLATION, expiresAt: 99 });
  const ticket = (sent[4]?.input as { TransactItems: Array<{ Put: { Item: Record<string, unknown>; ConditionExpression?: string } }> }).TransactItems;
  assert.deepEqual(ticket.map(({ Put }) => [Put.Item.PK, Put.Item.SK, Put.ConditionExpression]), [["TICKET#hash", "TICKET", "attribute_not_exists(PK)"], [`PHONEUSE#${A}`, "TICKET#hash", undefined]]);
  assert.equal(ticket[1]?.Put.Item.expiresAt, 99);
});
