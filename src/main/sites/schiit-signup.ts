import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Schiit Audio (headphone amps and DACs), on its own site: its register page asks a username, the password twice, the email, name, address and phone, with company, title and address 2 left empty; "Submit" creates the account. */
export default {
  kind: "signup",
  id: "schiit-signup",
  name: "Schiit Audio",
  startUrl: "https://www.schiit.com/register",
  allowedDomains: ["schiit.com"],
  category: "retail-electronics",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
