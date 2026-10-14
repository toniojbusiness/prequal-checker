import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Blue Collar Workwear (work boots and workwear, Olean, New York), on its own site. Its sign-up
 * page is one form: first and last name, email, the password twice and a promotional-emails box
 * the site ticks (unticked); "Sign Up" makes the account, and says "A verification email has been
 * sent to you", from a sender not yet known. The footer's subscribe box has a button of its own,
 * never clicked.
 */
export default {
  kind: "signup",
  id: "bluecollarworkwear-signup",
  name: "Blue Collar Workwear",
  startUrl: "https://www.bluecollarworkwear.com/signup",
  allowedDomains: ["bluecollarworkwear.com"],
  category: "retail-apparel",
  asks: ["emailed-link"],
  async fill(ctx) {
    const form = "form#signup-form";
    await ctx.cdp.waitFor(`${form} input[name="confirmPassword"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
