// The account's plan in the app: this computer's machine key, which the backend tells one
// computer's trial from another's by, and the Account card's line about the plan.
import assert from "node:assert/strict";
import { test } from "node:test";
import { machineIdOf, machineKeyOf, machineKeyReader, type MachineIdSources } from "../src/main/api/machineKey";
import { planLine } from "../src/shared/plan";
import type { PlanView } from "../src/shared/types";

const MAC_ID = "564D8B3C-1A2B-4C3D-9E8F-0123456789AB";

/** Machine ids read from what each OS answers, as the tests say it does. */
function sources(answers: { run?: (file: string, args: string[]) => string; read?: Record<string, string> }): MachineIdSources & { ran: string[][] } {
  const ran: string[][] = [];
  return {
    ran,
    run: async (file, args) => {
      ran.push([file, ...args]);
      if (!answers.run) throw new Error("no such command");
      return answers.run(file, args);
    },
    read: async (file) => {
      const text = answers.read?.[file];
      if (text === undefined) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      return text;
    },
  };
}

test("a machine key is an HMAC of the machine id: 43 characters, the same for the same id however it is written, and nothing like it", () => {
  const key = machineKeyOf(MAC_ID);
  assert.match(key, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(machineKeyOf(` ${MAC_ID.toLowerCase()}\n`), key);
  assert.notEqual(machineKeyOf("564d8b3c-1a2b-4c3d-9e8f-0123456789ac"), key);
  for (const part of MAC_ID.toLowerCase().split("-")) assert.ok(!key.toLowerCase().includes(part));
});

test("on a Mac the machine id is IOPlatformUUID, from ioreg", async () => {
  const mac = sources({ run: () => `+-o J316sAP  <class IOPlatformExpertDevice>\n    {\n      "IOPlatformSerialNumber" = "C02XXXXX"\n      "IOPlatformUUID" = "${MAC_ID}"\n    }\n` });
  assert.equal(await machineIdOf("darwin", mac), MAC_ID.toLowerCase());
  assert.deepEqual(mac.ran, [["/usr/sbin/ioreg", "-rd1", "-c", "IOPlatformExpertDevice"]]);
});

test("on Windows it is the registry's MachineGuid, from the 64-bit view", async () => {
  const pc = sources({ run: () => "\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography\r\n    MachineGuid    REG_SZ    3f1e2d4c-5b6a-4789-8a0b-1c2d3e4f5a6b\r\n\r\n" });
  assert.equal(await machineIdOf("win32", pc), "3f1e2d4c-5b6a-4789-8a0b-1c2d3e4f5a6b");
  assert.match(pc.ran[0]?.[0] ?? "", /System32\\reg\.exe$/);
  assert.deepEqual(pc.ran[0]?.slice(1), ["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid", "/reg:64"]);
});

test("on Linux it is /etc/machine-id, or D-Bus's", async () => {
  assert.equal(await machineIdOf("linux", sources({ read: { "/etc/machine-id": "0123456789abcdef0123456789abcdef\n" } })), "0123456789abcdef0123456789abcdef");
  assert.equal(await machineIdOf("linux", sources({ read: { "/var/lib/dbus/machine-id": "fedcba9876543210fedcba9876543210" } })), "fedcba9876543210fedcba9876543210");
});

test("a machine id that can't be read, or isn't one, is none", async () => {
  assert.equal(await machineIdOf("darwin", sources({})), null);
  assert.equal(await machineIdOf("darwin", sources({ run: () => '"IOPlatformUUID" = ""' })), null);
  assert.equal(await machineIdOf("darwin", sources({ run: () => '"IOPlatformUUID" = "not-a-uuid"' })), null);
  assert.equal(await machineIdOf("win32", sources({ run: () => "ERROR: The system was unable to find the specified registry key or value." })), null);
  assert.equal(await machineIdOf("linux", sources({ read: { "/etc/machine-id": "uninitialized\n" } })), null);
  assert.equal(await machineIdOf("freebsd", sources({})), null);
});

test("the machine key is read once a process, and again after a read that found none", async () => {
  let reads = 0;
  const key = machineKeyReader(async () => (reads++ ? MAC_ID : null));
  assert.equal(await key(), null);
  assert.equal(await key(), machineKeyOf(MAC_ID));
  assert.equal(await key(), machineKeyOf(MAC_ID));
  assert.equal(reads, 2);
  const failing = machineKeyReader(async () => Promise.reject(new Error("ioreg: not found")));
  assert.equal(await failing(), null);
});

const NOW = Date.parse("2026-10-14T12:00:00Z");
const plan = (view: Partial<PlanView>): PlanView => ({ state: "TRIAL", plan: "pro", allowed: true, reason: "trial", trialEndsAt: null, periodEnd: null, ...view });
const line = (view: Partial<PlanView>, now = NOW) => planLine(plan(view), now);

test("the card's line: the plan and its state in a few words, the trial's time left in whole hours", () => {
  assert.deepEqual(line({ trialEndsAt: NOW + 86_399_000 }), { text: "Pro trial - 23 h left", allowed: true });
  assert.equal(line({ trialEndsAt: NOW + 3_600_000 })?.text, "Pro trial - 1 h left");
  assert.equal(line({ trialEndsAt: NOW + 3_599_000 })?.text, "Pro trial - 60 min left");
  assert.equal(line({ trialEndsAt: NOW + 30_000 })?.text, "Pro trial - 1 min left");
  assert.equal(line({ trialEndsAt: NOW })?.text, "Pro trial - ending");
  assert.equal(line({ trialEndsAt: null })?.text, "Pro trial");
  assert.deepEqual(line({ state: "ACTIVE", plan: "starter", reason: "subscription_active" }), { text: "Starter - active", allowed: true });
  assert.equal(line({ state: "PAST_DUE", reason: "past_due_grace" })?.text, "Pro - payment past due");
  assert.deepEqual(line({ state: "PAST_DUE", allowed: false, reason: "payment_past_due" }), { text: "Pro - payment past due, paused", allowed: false });
  assert.equal(line({ state: "CANCELLED", reason: "cancelled_until_period_end", periodEnd: "2026-11-13T00:00:00Z" })?.text, "Pro - cancelled, ends Nov 13");
  assert.equal(line({ state: "CANCELLED", plan: null, periodEnd: null })?.text, "Cancelled");
  assert.deepEqual(line({ state: "EXPIRED", allowed: false, reason: "trial_ended" }), { text: "Expired", allowed: false });
  assert.equal(line({ state: "EXPIRED", plan: null, allowed: false, reason: "trial_used_on_this_computer" })?.text, "Expired - this computer already had a free trial");
  assert.equal(line({ state: "EXPIRED", plan: null, allowed: false, reason: "computer_unidentified" })?.text, "Expired - this computer couldn't be identified");
  assert.deepEqual(line({ state: "DISABLED", allowed: false, reason: "account_disabled" }), { text: "Disabled", allowed: false });
});

test("no line before the backend says, or while the terms are to be accepted", () => {
  assert.equal(line({ state: "unknown", plan: null, reason: null }), null);
  assert.equal(line({ state: "EXPIRED", plan: null, allowed: false, reason: "terms_required" }), null);
});
