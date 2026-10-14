import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Literati (book clubs and book fairs for children), on its own Django site: "Create Your
 * Account" asks first and last name, the email and a password; "Continue" creates the account,
 * agreeing to the terms by the click itself. The run ends there: no club, box or card is ever
 * picked.
 */
export default {
  kind: "signup",
  id: "literati-signup",
  name: "Literati",
  startUrl: "https://literati.com/signup/",
  allowedDomains: ["literati.com"],
  category: "retail-kids",
  async fill(ctx) {
    const form = "form:has(#id_password1)";
    await ctx.cdp.waitFor("#id_password1", 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
