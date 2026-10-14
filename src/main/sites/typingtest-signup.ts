import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * TypingTest.com (typing practice and tests, part of Sporcle), on its own site. Its account page
 * shows the log-in form; its "Sign Up" switch shows the create form instead: email, a password (at least 8 characters) twice, a
 * username (the profile's) and "Remember me" (left unticked); "Create Account" makes the free
 * account.
 */
export default {
  kind: "signup",
  id: "typingtest-signup",
  name: "TypingTest.com",
  startUrl: "https://www.typingtest.com/account.php",
  allowedDomains: ["typingtest.com"],
  category: "education",
  async fill(ctx) {
    const form = "form#account-signup-form";
    await ctx.cdp.click('a.mode-toggle[data-mode="signup"]', 30_000);
    await ctx.cdp.waitFor(`${form} input#signup-password-confirm`, 15_000);
    const run = withPasswordRule(ctx, /^.{8,}$/, "TypingTest.com takes only passwords of 8 or more characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
