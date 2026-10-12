import { clickLink } from "../adapters/kit/links";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * SLH INVITED (Small Luxury Hotels), on its Azure AD B2C sign-in (slhb2c.b2clogin.com): "Sign up
 * now" opens the register page, which first verifies the email ("SEND VERIFICATION CODE", a code
 * it emails, which Gmail types), then takes the account fields; "CREATE ACCOUNT" creates the free
 * club account.
 */
export default {
  kind: "signup",
  id: "slh-signup",
  name: "SLH INVITED",
  startUrl: "https://slh.com/login-redirect-page?returnUrl=/invited/my-invited",
  allowedDomains: ["slh.com", "b2clogin.com"],
  category: "travel",
  emailed: { from: ["slh.com"], confirm: /^verify code$/i },
  async fill(ctx) {
    await clickLink(ctx.cdp, /sign up now/i);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^(send verification code|verify code)$/i, submit: /^create account$/i, signUp: true, maxSteps: 5 });
  },
} satisfies SignupAdapter;
