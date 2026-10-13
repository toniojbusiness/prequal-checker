import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** OfficeSupply.com (office supplies), on its own site: its create form asks the email and a password, with email and text boxes left unticked and an optional mobile left empty; "Create Account" creates the account. */
export default {
  kind: "signup",
  id: "officesupply-signup",
  name: "OfficeSupply.com",
  startUrl: "https://www.officesupply.com/signin?create=1",
  allowedDomains: ["officesupply.com"],
  category: "retail-general",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
