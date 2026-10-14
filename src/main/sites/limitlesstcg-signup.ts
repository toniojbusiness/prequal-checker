import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Limitless TCG (trading-card-game tournament platform and deck database), its own account site:
 * /signup's "Create an account" asks the email, a username and the password twice, with the
 * required "I have read and accept the terms of service and privacy policy" box, ticked;
 * "Continue" creates the account, and the confirmation code it may email is read from Gmail.
 */
export default {
  kind: "signup",
  id: "limitlesstcg-signup",
  name: "Limitless TCG",
  startUrl: "https://account.limitlesstcg.com/signup",
  allowedDomains: ["limitlesstcg.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form:has(#tos)";
    await ctx.cdp.waitFor(`${form} input#s4`, 30_000);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^continue$/i, signUp: true, form, maxSteps: 3 });
  },
} satisfies SignupAdapter;
