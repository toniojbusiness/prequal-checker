import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The create form, apart from the page's language and sign-out forms. */
const FORM = 'form:has(input[name="user[email]"])';

/**
 * Login.gov's account, the sign-in many federal sites share (secure.login.gov, "Create an account
 * for new users"): the email, the language of its emails (left on "English (default)") and the
 * box "I read and accept the Login.gov Rules of Use" (ticked), ending in "Submit". Login.gov then
 * emails a link to confirm the address, which Gmail opens in the panel: its page asks for a
 * password of 12 or more characters, typed from the saved ones and sent with "Continue".
 *
 * What follows is the user's: Login.gov requires at least one more way to sign in before the
 * account can be used (its "Authentication method setup": an authentication app, a security key,
 * a text or voice message, or backup codes, which need no phone), set up in the panel or at the
 * first sign-in.
 */
export default {
  kind: "signup",
  id: "login-gov-signup",
  name: "Login.gov",
  startUrl: "https://secure.login.gov/sign_up/enter_email",
  allowedDomains: ["login.gov"],
  category: "services",
  emailed: { from: ["login.gov"], link: "login.gov", setPassword: /^continue$/i },
  async fill(ctx) {
    await ctx.cdp.waitFor(`${FORM} input[name="user[email]"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^submit$/i,
      signUp: true,
      form: FORM,
      maxSteps: 2,
      // Its design system parks the real Rules of Use box far off the left edge and draws one in
      // its label: the box is put back in the page's flow, where it can be clicked.
      beforePage: async ({ cdp }) => {
        await cdp.evaluate(`void document.querySelectorAll("input.usa-checkbox__input").forEach(el => { el.style.position = "static"; })`);
      },
    });
  },
} satisfies SignupAdapter;
