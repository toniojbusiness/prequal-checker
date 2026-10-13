import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** House of CB (womenswear), on its own site: its register page asks the name, country and state, the email twice, a mobile number and the password twice, with a marketing box left unticked; "Register" creates the account. Its cookie banner is answered "Continue without accepting non-essential cookies". */
export default {
  kind: "signup",
  id: "houseofcb-signup",
  name: "House of CB",
  startUrl: "https://app.houseofcb.com/register",
  allowedDomains: ["houseofcb.com"],
  category: "retail-apparel",
  async fill(ctx) {
    await declineCookies(ctx.cdp, { reject: /^continue without accepting\b/i });
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
