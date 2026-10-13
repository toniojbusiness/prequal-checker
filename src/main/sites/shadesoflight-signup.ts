import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Shades of Light (lighting, rugs and decor), on its own site: its login page holds "Create an Account" (email and password twice, with an email-list box left unticked), the form with a confirm box; its button creates the account. */
export default {
  kind: "signup",
  id: "shadesoflight-signup",
  name: "Shades of Light",
  startUrl: "https://www.shadesoflight.com/login",
  allowedDomains: ["shadesoflight.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has(input[type="password"] ~ input[type="password"]), form:has(input[name*="confirm" i]), form:has(input[id*="confirm" i])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
