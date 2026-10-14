import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Drag City (independent record label and its record shop, Chicago), on its own Rails site:
 * /users/sign_up asks a username, the email, first and last name and the password twice; "Sign up"
 * creates the account. The header's sign-in form is never filled.
 */
export default {
  kind: "signup",
  id: "dragcity-signup",
  name: "Drag City",
  startUrl: "https://www.dragcity.com/users/sign_up",
  allowedDomains: ["dragcity.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form.formtastic.user";
    await ctx.cdp.waitFor(`${form} #user_password_confirmation`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
