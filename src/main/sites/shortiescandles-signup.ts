import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Shortie's Candle Company (scented candles and wax melts, Reno, Nevada), on its own site:
 * account.cgi?f=create is one form behind a Login / Create Account tab switcher; the "Create
 * Account" tab (clicked first where its fields are hidden) asks the email twice, first and last
 * name, a birthday and the password twice, with a promotions box left unticked. The form's one
 * button, relabelled by the tab, creates the account.
 */
export default {
  kind: "signup",
  id: "shortiescandles-signup",
  name: "Shortie's Candle Company",
  startUrl: "https://shortiescandles.com/account.cgi?f=create",
  allowedDomains: ["shortiescandles.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form[action*="account.cgi"]';
    await ctx.cdp.waitFor(`${form} #loginbut`, 30_000);
    await ctx.cdp.evaluate(`(() => { const tab = document.querySelector("#tab2"); const pw = [...document.querySelectorAll('${form} input[type="password"]')]; if (tab && pw.filter(el => el.getClientRects().length > 0).length < 2) tab.click(); return true; })()`);
    await ctx.cdp.waitUntil(`[...document.querySelectorAll('${form} input[type="password"]')].filter(el => el.getClientRects().length > 0).length >= 2`, 10_000, "the create-account fields");
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create (an |your )?account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
