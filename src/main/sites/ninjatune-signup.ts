import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Ninja Tune (independent record label, London), its shop account on its own site: /register asks
 * the email and the password twice (at least 6 characters), with the required "Agree to the Terms
 * and Conditions" box, ticked, and the "You consent to receive emails" box the site ticks,
 * unticked; "Register" creates the account, and the page then says "You have registered as" the
 * email above the same form.
 */
export default {
  kind: "signup",
  id: "ninjatune-signup",
  name: "Ninja Tune",
  startUrl: "https://www.ninjatune.net/register",
  allowedDomains: ["ninjatune.net"],
  category: "entertainment",
  async fill(ctx) {
    const form = 'form[action="/register"]';
    await ctx.cdp.waitFor(`${form} input[name="repassword"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, madeText: /\byou have registered as\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
