import { clickButton, fillSteps, scanPage, type FillOutcome } from "../../adapters/stepFiller";
import type { AdapterContext } from "../../adapters/types";

/**
 * Both sites show a OneTrust cookie notice that covers part of the join form (Hollister's as a
 * modal over the whole page). Answered with the least sharing: every optional category off,
 * then "Confirm My Preferences". Abercrombie's notice first needs "Confirm My Choices", which
 * opens those preferences.
 */
async function declineOptionalCookies(ctx: AdapterContext, timeoutMs = 15_000): Promise<void> {
  const { cdp } = ctx;
  const deadline = Date.now() + timeoutMs;
  let confirmed = false;
  while (Date.now() < deadline) {
    const buttons = (await scanPage(cdp)).buttons.filter((b) => !b.disabled);
    // Hollister's notice has a "Confirm My Preferences" of its own, which opens the preferences
    // with another: answered the same way until neither shows.
    const confirm = buttons.find((b) => /^confirm my preferences$/i.test(b.text));
    if (confirm) {
      await cdp.evaluate(`void document.querySelectorAll('#onetrust-consent-sdk input[type=checkbox]:is([id^="ot-group-id-"], [name^="ot-group-id-"]):checked:not(:disabled)').forEach(el => el.click())`);
      await cdp.click(`[data-pq-id="${confirm.pqId}"]`);
      confirmed = true;
      await cdp.sleep(1000);
      continue;
    }
    if (confirmed) {
      ctx.log("Turned off optional cookies");
      return;
    }
    const choices = buttons.find((b) => /^confirm my choices$/i.test(b.text));
    if (choices) {
      await cdp.click(`[data-pq-id="${choices.pqId}"]`);
      await cdp.sleep(1000);
      continue;
    }
    await cdp.sleep(300);
  }
}

/**
 * Abercrombie & Fitch and Hollister share one storefront platform, each with its own accounts
 * and rewards program. "Sign In or Join" opens an account drawer whose "Join" opens the join
 * form: email and password, then "Continue", which only checks the email (a new one gets the
 * rest of the form: name, phone, birthday, terms; a known one is signed in instead). The second
 * step's button (`create`, named after the rewards program) creates the account. Join is picked
 * by its test id: the footer's newsletter button also reads "Join".
 */
export async function anfJoin(ctx: AdapterContext, create: RegExp): Promise<FillOutcome> {
  await declineOptionalCookies(ctx);
  await clickButton(ctx.cdp, /^sign in or join$/i, 30_000);
  // The menu holds "Join" for a visitor, and the account and "Sign Out" for one signed in.
  const signedIn = await ctx.cdp
    .waitUntil(`document.querySelector('[data-testid="logged-out-menu-join"]') ? "join" : /\\bsign out\\b/i.test(document.body.innerText) ? "signed-in" : ""`, 20_000, "the account menu")
    .then(() => ctx.cdp.evaluate<boolean>(`!document.querySelector('[data-testid="logged-out-menu-join"]')`));
  if (signedIn) {
    ctx.log("Already signed in to this account, so there is nothing to create");
    return "existing-account";
  }
  await ctx.cdp.click('[data-testid="logged-out-menu-join"]');
  // The dialog opens empty and loads its form a moment later.
  await ctx.cdp.waitFor('input[name="password"]', 20_000);
  return fillSteps(ctx, { next: /^continue$/i, submit: create, signUp: true, maxSteps: 4 });
}
