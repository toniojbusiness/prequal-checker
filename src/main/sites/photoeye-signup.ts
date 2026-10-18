import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * photo-eye (photobook store and gallery, Santa Fe), on its own site: its register page asks the
 * name, email twice and password twice, with its three newsletter boxes left unticked; "Register"
 * creates the account (not the footer's "Subscribe"). Since October 2026 "Register" leads to a step
 * asking for a code it emails (on 2026-10-17 the run stopped there), which Gmail types.
 */
export default {
  kind: "signup",
  id: "photoeye-signup",
  name: "photo-eye",
  startUrl: "https://www.photoeye.com/account/register",
  allowedDomains: ["photoeye.com"],
  category: "retail-print",
  emailed: { from: ["photoeye.com"] },
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
