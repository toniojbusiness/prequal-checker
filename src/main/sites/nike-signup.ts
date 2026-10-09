import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { enterEmail } from "../adapters/kit/emailFirst";

/**
 * Nike's join page asks for the email first ("Enter your email to join us or sign in"). A new
 * email gets "Now let's make you a Nike Member.": the 8-digit code Nike has just emailed (the
 * user types it, or Gmail from the email: see SignupAdapter.emailed), first and last name, password, shopping preference (Men's or Women's), date
 * of birth, an email-offers box left as it is, and a box agreeing to Nike's Privacy Policy and
 * Terms of Use, then "Create Account". A known email gets "What's your password?" or a sign-in
 * code instead. Converse keeps accounts of its own (see converse-signup.ts).
 */
export default {
  kind: "signup",
  id: "nike-signup",
  name: "Nike",
  // Redirects to accounts.nike.com/lookup.
  startUrl: "https://www.nike.com/register",
  allowedDomains: ["nike.com"],
  emailed: { from: ["nike.com"] },
  async fill(ctx) {
    const email = await enterEmail(ctx, {
      email: 'input[name="credential"]',
      button: /^continue$/i,
      newEmail: /make you a nike member/i,
      knownEmail: /what['’]s your password|code sent to your (email|phone)|\buse password\b/i,
    });
    if (email === "existing-account") {
      ctx.log("Nike already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 3 });
  },
} satisfies SignupAdapter;
