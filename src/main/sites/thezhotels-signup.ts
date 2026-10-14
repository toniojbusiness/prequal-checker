import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The Z Hotels (London and UK city hotels) and its free "Z member" club, on its own booking site:
 * the log-in page's "Join Now" opens the join form: first name, surname, the email and a password,
 * with the terms and conditions box, ticked; its "Join Now" creates the membership. The log-in
 * form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "thezhotels-signup",
  name: "The Z Hotels",
  startUrl: "https://bookings.thezhotels.com/login",
  allowedDomains: ["thezhotels.com"],
  category: "travel",
  async fill(ctx) {
    const form = "form#loyalty-signup";
    await ctx.cdp.waitFor('form[action$="/login/process"]', 30_000);
    if (!(await ctx.cdp.exists(`${form} #password`))) await clickButton(ctx.cdp, /^join now$/i);
    await ctx.cdp.waitFor(`${form} #password`, 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^join now$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
