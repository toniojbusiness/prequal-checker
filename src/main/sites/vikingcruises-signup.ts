import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickLink } from "../adapters/kit/links";

/**
 * Viking's accounts are My Viking Journey's (www.viking.com/myjourney, which vikingcruises.com
 * doesn't link), signed in through its Azure AD B2C pages on login.viking.com. The sign-in page's
 * "create your account." opens "Create your account": an email, whose CONTINUE emails a
 * verification code, so even a test run sends one. The code box and its "Verify code" go to the
 * user, or Gmail types the code from the email and clicks it (see SignupAdapter.emailed), after
 * which the page's "Create" goes on. What follows "Create" is unseen: the site's page
 * settings name it the page's continue button, so it may create the account from the verified
 * email alone or lead to a page asking for more (a name, a password). No booking is needed.
 */
export default {
  kind: "signup",
  id: "vikingcruises-signup",
  name: "Viking",
  // Redirects to the B2C sign-in page.
  startUrl: "https://www.viking.com/myjourney",
  allowedDomains: ["viking.com"],
  testRunSideEffect: "emails you a verification code",
  emailed: { from: ["viking.com"], confirm: /^verify code$/i },
  async fill(ctx) {
    await clickLink(ctx.cdp, /^create your account\.?$/i, 30_000);
    await ctx.cdp.waitFor("#email", 15_000);
    return fillSteps(ctx, {
      next: /^continue$/i,
      submit: /^create$/i,
      signUp: true,
      blockers: [{ selector: "#verificationCode", what: 'the code Viking emailed you (type it in and click "Verify code")', emailed: true }],
      existingAccount: /\ba user with the specified id already exists\b/i,
      maxSteps: 3,
    });
  },
} satisfies SignupAdapter;
