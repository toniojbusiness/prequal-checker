// A SuccessFactors career site's create form (src/main/sites/families/successfactors.ts): where it
// doesn't show in time, the run says what the page shows and loads it once more.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AdapterContext } from "../src/main/adapters/types";
import { waitForCreateForm } from "../src/main/sites/families/successfactors";

function fakeCtx(shows: number) {
  const calls: string[] = [];
  const logs: string[] = [];
  let waits = 0;
  const cdp = {
    waitFor: async (selector: string) => {
      calls.push(`wait ${selector}`);
      if (++waits < shows) throw new Error(`Timed out waiting for "${selector}"`);
    },
    evaluate: async () => '"Career Opportunities" at /career, saying "Loading..."',
    goto: async (url: string) => {
      calls.push(`goto ${url}`);
    },
  };
  const ctx = { cdp, log: (m: string) => logs.push(m) } as unknown as AdapterContext;
  return { ctx, calls, logs };
}

test("the create form that shows at once is used, the page not loaded again", async () => {
  const { ctx, calls, logs } = fakeCtx(1);
  await waitForCreateForm(ctx, "https://career4.successfactors.com/career?company=x");
  assert.equal(calls.length, 1);
  assert.deepEqual(logs, []);
});

test("a create form that doesn't show is waited for once more, after logging what the page showed and loading it again", async () => {
  const { ctx, calls, logs } = fakeCtx(2);
  await waitForCreateForm(ctx, "https://career4.successfactors.com/career?company=x");
  assert.deepEqual(calls.map((c) => c.split(" ")[0]), ["wait", "goto", "wait"]);
  assert.equal(calls[1], "goto https://career4.successfactors.com/career?company=x");
  assert.deepEqual(logs, ['The create form didn\'t show in 45 s: the page shows "Career Opportunities" at /career, saying "Loading...". Loading it once more']);
});

test("a form that doesn't show the second time either fails the run, as before", async () => {
  const { ctx } = fakeCtx(3);
  await assert.rejects(waitForCreateForm(ctx, "https://career4.successfactors.com/career?company=x"), /Timed out waiting for/);
});
