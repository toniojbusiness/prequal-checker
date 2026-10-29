// A Shopify customer-accounts store's email page (src/main/sites/families/shopify-accounts.ts):
// where Shop's "Continue with shop" card takes the place of the store's "Continue" as the email is
// typed, the run unticks the marketing box and uses the email instead; where none shows, the page
// is left to the filler.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AdapterContext } from "../src/main/adapters/types";
import type { Cdp } from "../src/main/cdp";
import { useEmailInstead } from "../src/main/sites/families/shopify-accounts";

function fakeCtx({ emailPage = true, card = true, ticked = 1, clicks = true } = {}) {
  const calls: string[] = [];
  const logs: string[] = [];
  const cdp = {
    waitFor: async (selector: string) => {
      calls.push("wait for the email box");
      if (!emailPage) throw new Error(`Timed out waiting for "${selector}"`);
    },
    fill: async (_selector: string, text: string, options: { keyByKey?: boolean }) => {
      calls.push(`type ${text}${options.keyByKey ? " key by key" : ""}`);
    },
    waitUntil: async (_predicate: string, _timeoutMs: number, what: string) => {
      calls.push(`wait for ${what}`);
      if (!card) throw new Error(`Timed out waiting for ${what}`);
    },
    evaluate: async () => {
      calls.push("untick");
      return ticked;
    },
  };
  const ctx = { cdp, profile: { email: "sam@example.com" }, log: (m: string) => logs.push(m) } as unknown as AdapterContext;
  const click = async (_cdp: Cdp) => {
    calls.push("use email instead");
    return clicks;
  };
  return { ctx, calls, logs, click };
}

test("Shop's card is answered with the email instead, the marketing box unticked first", async () => {
  const { ctx, calls, logs, click } = fakeCtx();
  await useEmailInstead(ctx, click);
  assert.deepEqual(calls, ["wait for the email box", "type sam@example.com key by key", "wait for Shop's card", "untick", "use email instead"]);
  assert.deepEqual(logs, [
    "Email me with news and offers: an optional marketing box the site had ticked, so it is unticked",
    "Shop offered to sign in with this email: used the email instead",
  ]);
});

test("a store that doesn't tick the marketing box says nothing of it", async () => {
  const { ctx, logs, click } = fakeCtx({ ticked: 0 });
  await useEmailInstead(ctx, click);
  assert.deepEqual(logs, ["Shop offered to sign in with this email: used the email instead"]);
});

test("a card whose button takes no click is said so in the log", async () => {
  const { ctx, logs, click } = fakeCtx({ ticked: 0, clicks: false });
  await useEmailInstead(ctx, click);
  assert.deepEqual(logs, ['Shop offered to sign in with this email, but its "Use email instead" took no click']);
});

test("with no card the email is typed and the store's own Continue left to the filler", async () => {
  const { ctx, calls, logs, click } = fakeCtx({ card: false });
  await useEmailInstead(ctx, click);
  assert.deepEqual(calls, ["wait for the email box", "type sam@example.com key by key", "wait for Shop's card"]);
  assert.deepEqual(logs, []);
});

test("a page with no email box is left as it is", async () => {
  const { ctx, calls, click } = fakeCtx({ emailPage: false });
  await useEmailInstead(ctx, click);
  assert.deepEqual(calls, ["wait for the email box"]);
});
