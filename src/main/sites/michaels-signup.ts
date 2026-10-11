import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Michaels' create-account page (/signup; its sign-in page asks for a phone number or email
 * first) is one form: first and last name, a mobile phone (marked optional, its wording "Required
 * when you sign up for Michaels Rewards or Michaels Text Messages", yet refused empty once
 * "Continue" is clicked, as seen in a real run in October 2026, so it is filled), the email, a password (6 to 20 characters with an upper- and a lower-case letter and a digit,
 * no spaces), an optional birthday as MM/DD, and a Michaels-emails box and a texts box, both left
 * as they are. "Continue" creates the account and agrees to the terms by the click itself; the
 * site then asks for a code it emails to confirm the address. A known email
 * gets "This email address is already associated with an account." Its cookie notice along the
 * bottom covers nothing and is left.
 * Gmail types the code from the email (see SignupAdapter.emailed).
 */
export default {
  kind: "signup",
  id: "michaels-signup",
  name: "Michaels",
  startUrl: "https://www.michaels.com/signup",
  allowedDomains: ["michaels.com"],
  // A real run in October 2026 got a code to type after "Continue", from michaels.com.
  emailed: { from: ["michaels.com"] },
  async fill(ctx) {
    const form = 'form:has(input[name="phoneNumber"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^continue$/i,
      signUp: true,
      form,
      // Its "Verify your account" dialog, opened as the form is filled once the phone number (or
      // email) is one it knows: it offers to email a code to sign that account in.
      existingAccount: /\bwe found an existing account\b/i,
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
