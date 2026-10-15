import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Limitless TCG (trading-card-game tournament platform and deck database), its own account site:
 * /signup's "Create an account" asks the email, a username and the password twice, with the
 * required "I have read and accept the terms of service and privacy policy" box, ticked;
 * "Continue" creates the account and emails a 6-digit code ("Plase enter the 6-digit code that was
 * sent to"), read from Gmail into its "Code" box and sent with "Confirm".
 */
export default {
  kind: "signup",
  id: "limitlesstcg-signup",
  name: "Limitless TCG",
  startUrl: "https://account.limitlesstcg.com/signup",
  allowedDomains: ["limitlesstcg.com"],
  category: "entertainment",
  emailed: { from: ["limitlesstcg.com"], confirm: /^confirm$/i },
  async fill(ctx) {
    // One form per page: the account step, then the code step.
    await ctx.cdp.waitFor("form:has(#tos) input#s4", 30_000);
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^continue$/i,
      signUp: true,
      blockers: [{ text: /\benter the 6-digit code that was sent to\b/i, what: "the code Limitless TCG emailed you", emailed: true }],
      maxSteps: 3,
    });
  },
} satisfies SignupAdapter;
