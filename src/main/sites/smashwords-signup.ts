import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Smashwords (ebook store, Draft2Digital's), on its own site: email, the password twice, a username
 * (the profile's), and "I accept the Smashwords Terms of Service" and "I accept Smashwords' Privacy
 * Policy", both ticked; "Sign me up!" makes the reader account.
 */
export default {
  kind: "signup",
  id: "smashwords-signup",
  name: "Smashwords",
  startUrl: "https://www.smashwords.com/signup/",
  allowedDomains: ["smashwords.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form#signupForm";
    await ctx.cdp.waitFor(`${form} input#passwordconf`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign me up!?$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
