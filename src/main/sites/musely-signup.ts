import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Musely (prescription skincare by telehealth; the account is free, treatments are paid), on its
 * own site: the sign-up form asks first and last name, the email and the password twice;
 * "Continue", greyed out until every box is valid, sends a code to the email, read from Gmail,
 * which creates the account. The run stops there,
 * before the first skin question or any payment page.
 */
export default {
  kind: "signup",
  id: "musely-signup",
  name: "Musely",
  startUrl: "https://www.musely.com/signup",
  allowedDomains: ["musely.com"],
  emailed: { from: ["musely.com"] },
  category: "health",
  async fill(ctx) {
    const form = "form:has(#signup-email)";
    await ctx.cdp.waitFor(`${form} #ls-password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, form, maxSteps: 3 });
  },
} satisfies SignupAdapter;
