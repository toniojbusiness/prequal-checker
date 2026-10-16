import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its hidden "Anti-spam" box (`email_2`), a trap for bots: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "honeypot", ask: [/\bemail_2\b/i, /\banti-?spam\b/i], controls: ["text"], answer: () => leave() }];

/**
 * Panakeia (a medical products distributor and home oxygen, Washington DC), on WooCommerce. Its account page holds the log-in form and, beside it,
 * "Register": email and one password, beside a hidden "Anti-spam" box for bots, left empty; "Register" makes the shop account. No prescription, insurance or patient
 * relationship is asked.
 */
export default {
  kind: "signup",
  id: "panakeia-signup",
  name: "Panakeia",
  startUrl: "https://panakeiausa.com/my-account/?action=register",
  allowedDomains: ["panakeiausa.com"],
  category: "health",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
