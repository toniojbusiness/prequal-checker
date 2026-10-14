import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Overland Sheepskin Co., on its own site: its sign-up page asks the email, name and password twice, with an optional title and birthday left empty and a newsletter box left unticked; "Sign Up" creates the account. Its cookie banner is answered "Deny non-essential". */
export default {
  kind: "signup",
  id: "overland-signup",
  name: "Overland Sheepskin Co.",
  startUrl: "https://www.overland.com/signup",
  allowedDomains: ["overland.com"],
  category: "retail-apparel",
  async fill(ctx) {
    await declineCookies(ctx.cdp, { reject: /^deny non-essential$/i });
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
