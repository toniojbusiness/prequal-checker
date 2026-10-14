import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Therapro (therapy, education and family tools), on NetSuite SuiteCommerce: its login page's create form asks the name, email and password twice, with an optional company left empty and a sign-up box left unticked; "Create Account" creates the account. */
export default {
  kind: "signup",
  id: "therapro-signup",
  name: "Therapro",
  startUrl: "https://checkout.therapro.com/checkout-2-05-0/index.ssp?is=login&sc=6&login=T&sc=6&origin=customercenter",
  allowedDomains: ["therapro.com"],
  category: "retail-general",
  async fill(ctx) {
    // NetSuite's login page holds the sign-in form and, beside it, the create form, the one with a name box.
    const form = 'form:has(input[type="password"]):has(input[name*="first" i], input[id*="first" i])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
