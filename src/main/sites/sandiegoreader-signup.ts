import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * San Diego Reader (San Diego's free alt-weekly), its own Django site: /accounts/register/'s
 * "Register for an account" form asks a username, the email and the password twice; "Sign up"
 * creates the account. The footer's newsletter box is outside the form, never filled.
 */
export default {
  kind: "signup",
  id: "sandiegoreader-signup",
  name: "San Diego Reader",
  startUrl: "https://www.sandiegoreader.com/accounts/register/",
  allowedDomains: ["sandiegoreader.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form.signup_form";
    await ctx.cdp.waitFor(`${form} #id_password2`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
