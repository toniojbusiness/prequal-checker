import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Tommy Bahama (resort wear and home), on SAP Commerce: its login page holds the sign-in form and, beside it, the create form (email twice, name, country, ZIP and password twice, with an information box left unticked), the form with a first-name box; "Create Your Account" creates the account. */
export default {
  kind: "signup",
  id: "tommybahama-signup",
  name: "Tommy Bahama",
  startUrl: "https://www.tommybahama.com/en/login",
  allowedDomains: ["tommybahama.com"],
  category: "retail-apparel",
  async fill(ctx) {
    const form = 'form:has(input[type="password"]):has(input[name*="first" i], input[id*="first" i])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create your account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
