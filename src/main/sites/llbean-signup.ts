import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * L.L.Bean Rewards, on HCL Commerce: its "Secure Login" page's "CREATE AN ACCOUNT" asks the email
 * first; "CONTINUE" goes on to the account step (password and name), whose button creates the
 * account. Its social sign-in buttons, whose box covers that button in the panel, are hidden.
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
    // Its social sign-in buttons' box lies over its create button in the panel: hidden.
    const hideSocial = async () => void (await ctx.cdp.evaluate(`document.querySelectorAll('[class*="Social_social-container"]').forEach((el) => (el.style.display = "none"))`));
    return fillSteps(ctx, { beforePage: hideSocial, next: /^continue$/i, nextOnlyIfText: /join\. shop\. get rewarded/i, submit: /^(create (an |my )?account|join|sign up|submit|create)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
