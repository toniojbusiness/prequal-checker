import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * KÜHL, on its own storefront. Its "Login or Register" page holds a sign-in form and, beside it,
 * the sign-up form: email, first and last name, and the password twice. "Sign Up" creates the
 * account. The run keeps to the sign-up form, known by its email box.
 */
export default {
  kind: "signup",
  id: "kuhl-signup",
  name: "KÜHL",
  startUrl: "https://www.kuhl.com/accounts/login-register/",
  allowedDomains: ["kuhl.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor("#id_email_register", 30_000);
    // Its OneTrust cookie banner opens over the page, modal, and the form can't be reached under it.
    await declineCookies(ctx.cdp, { oneTrust: true });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: "form:has(#id_email_register)", maxSteps: 2 });
  },
} satisfies SignupAdapter;
