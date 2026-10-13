import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Maus & Hoffman (designer menswear and womenswear), on its own site: its create page asks the email, password twice and the billing name, address and phone, shipping to the same address; "Create Account" creates the account. */
export default {
  kind: "signup",
  id: "mausandhoffman-signup",
  name: "Maus & Hoffman",
  startUrl: "https://mausandhoffman.com/account/create",
  allowedDomains: ["mausandhoffman.com"],
  category: "retail-apparel",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
