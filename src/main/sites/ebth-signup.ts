import { clickLink } from "../adapters/kit/links";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** EBTH (Everything But The House, online estate sales), on its own site: its home page's "Register" opens the sign-up panel (email and a password); "Sign Me Up!" creates the account. */
export default {
  kind: "signup",
  id: "ebth-signup",
  name: "EBTH (Everything But The House)",
  startUrl: "https://www.ebth.com/",
  allowedDomains: ["ebth.com"],
  category: "retail-general",
  async fill(ctx) {
    await clickLink(ctx.cdp, /^register$/i);
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign me up!?$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
