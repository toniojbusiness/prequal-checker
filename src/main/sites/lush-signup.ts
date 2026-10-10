import { handOffIfBlocked } from "../adapters/guards";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { enterEmail } from "../adapters/kit/emailFirst";

/**
 * Lush signs in and creates accounts on id.lush.com (run on Stytch), reached from the shop's
 * "Login" link (/api/auth/login). Its first page, "Log in or Sign up", asks only for the email;
 * Next looks it up ("Checking email") and redraws the page. A known email gets "Login" with a
 * password box and "Forgot your password?"; a new one gets "Sign up": the email again and a
 * required box, "By signing up you agree to our terms and conditions and privacy notice". That
 * page's Next emails a 6-digit code ("Check your email"), which goes to the user or Gmail types
 * from the email (see SignupAdapter.emailed); "Submit code"
 * then leads to "Set password" (a password and its confirmation), whose button finishes the
 * account. The newsletter box shows only on links from a Lush campaign. Cloudflare can check the
 * visitor on www.lush.com before it sends them on ("Performing security verification"); that goes
 * to the user.
 * Seen in real runs: past the emailed code the "Set password" page's button reads "Update
 * password", and an email that began signing up before goes from the first Next straight to the
 * code.
 */
export default {
  kind: "signup",
  id: "lush-signup",
  name: "Lush",
  startUrl: "https://www.lush.com/api/auth/login",
  allowedDomains: ["lush.com"],
  testRunSideEffect: "emails you a verification code",
  emailed: { from: ["lush.com"] },
  async fill(ctx) {
    // The check replaces the page, so the email box can't show until the user has passed it.
    await handOffIfBlocked(ctx);
    const email = await enterEmail(ctx, {
      email: 'input[name="email"]',
      button: /^next$/i,
      // Or straight to its code ("Check your email", "A code was sent to ..."), as an email that
      // began signing up before gets.
      newEmail: /\bby signing up you agree\b|\ba code was sent to\b/i,
      knownEmail: /\bforgot your password\b/i,
    });
    if (email === "existing-account") return email;
    return fillSteps(ctx, { next: /^(next|submit code)$/i, submit: /^(set|update) password$/i, signUp: true, maxSteps: 5 });
  },
} satisfies SignupAdapter;
