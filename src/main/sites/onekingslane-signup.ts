import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickIfShown } from "../adapters/kit/popups";

/**
 * One Kings Lane's own site: its sign-up form beside the sign-in form (first and last name, email,
 * password twice, phone, a newsletter box, unticked); "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "onekingslane-signup",
  name: "One Kings Lane",
  startUrl: "https://www.onekingslane.com/login",
  allowedDomains: ["onekingslane.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#sign_up_form input#sign_up_re_enter_password', 30_000);
    // A Bounce Exchange email-offer pop-up can cover the form: closed by its own close control.
    await clickIfShown(ctx.cdp, ".bx-close, .bx-close-link", 5000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form#sign_up_form', maxSteps: 2 });
  },
} satisfies SignupAdapter;
