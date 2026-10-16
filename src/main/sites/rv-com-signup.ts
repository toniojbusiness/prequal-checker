import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * RV.com (RV news, guides and newsletters, Good Sam Enterprises), on WordPress: its register page
 * asks the email, the password twice, the first and last name and the ZIP, beside an email
 * information box (unticked); "Register" creates the free account.
 */
export default {
  kind: "signup",
  id: "rv-com-signup",
  name: "RV.com",
  startUrl: "https://www.rv.com/register/",
  allowedDomains: ["rv.com"],
  category: "travel",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="password_confirm"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
