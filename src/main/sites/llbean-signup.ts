import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * L.L.Bean Rewards, on HCL Commerce: its "Secure Login" page's "CREATE AN ACCOUNT" asks the email
 * first; "CONTINUE" goes on to the account step (password and name), whose button creates the
 * account.
 */
export default {
  kind: "signup",
  id: "llbean-signup",
  name: "L.L.Bean",
  startUrl: "https://www.llbean.com/webapp/wcs/stores/servlet/LogonForm",
  allowedDomains: ["llbean.com"],
  category: "retail-apparel",
  async fill(ctx) {
    await clickButton(ctx.cdp, /^create an account$/i);
    return fillSteps(ctx, { next: /^continue$/i, nextOnlyIfText: /join\. shop\. get rewarded/i, submit: /^(create (an |my )?account|join|sign up|submit|create)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
