import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * A free Fabletics account comes from its style quiz: "Skip quiz" goes straight to its last step
 * ("One last thing! Your offer is waiting!"), asking for optional sizes, how you heard of
 * Fabletics, first name, email, password, an optional phone and ZIP. "Unlock Offer!" creates
 * the account, with no payment or membership: the VIP membership starts only with a purchase
 * that opts into it, so the run never goes past this page. Submitting with a phone number also
 * agrees to marketing texts, so the phone box is left empty.
 */
export default {
  kind: "signup",
  id: "fabletics-signup",
  name: "Fabletics",
  // Redirects to the quiz.
  startUrl: "https://www.fabletics.com/get-started",
  allowedDomains: ["fabletics.com"],
  async fill(ctx) {
    await clickButton(ctx.cdp, /^skip quiz$/i, 30_000);
    await ctx.cdp.waitFor('input[name="password"]', 15_000);
    // An empty phone answer keeps the box empty: giving a number is the texts consent.
    const withoutPhone = { ...ctx, profile: { ...ctx.profile, phone: "" } };
    // One page, so there is never a button to advance with.
    return fillSteps(withoutPhone, { next: /(?!)/, submit: /^unlock offer!?$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
