import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Villaway's free traveler account (luxury villa rentals): first and last name, email, phone and
 * password twice. "Sign Up" makes it, and says "Check your inbox and verify your email!": the link
 * it emails, from a sender not yet known.
 */
export default {
  kind: "signup",
  id: "villaway-signup",
  name: "Villaway",
  startUrl: "https://www.villaway.com/register",
  allowedDomains: ["villaway.com"],
  category: "travel",
  asks: ["emailed-link"],
  async fill(ctx) {
    await clickButtonIfShown(ctx.cdp, /^accept$/i, 6_000);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
