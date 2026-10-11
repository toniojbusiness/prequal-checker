import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * DVD Empire's own site: its sign-in page's "Create Your Account" opens a dialog with the create
 * form (email and password twice); "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "dvdempire-signup",
  name: "DVD Empire",
  startUrl: "https://www.dvdempire.com/account/loginpage",
  allowedDomains: ["dvdempire.com"],
  async fill(ctx) {
    // The form sits in a dialog that "Create Your Account" opens.
    await ctx.cdp.click('button[data-target="#createAccountModal"]', 30_000);
    await ctx.cdp.waitFor('form[action="/Account/CreateAcctBS3"] input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form[action="/Account/CreateAcctBS3"]', maxSteps: 2 });
  },
} satisfies SignupAdapter;
