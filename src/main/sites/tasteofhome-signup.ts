import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Taste of Home's own sign-in service (auth.tasteofhome.com, FusionAuth): email, password twice,
 * first and last name; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "tasteofhome-signup",
  name: "Taste of Home",
  startUrl: "https://auth.tasteofhome.com/oauth2/register?client_id=2dfc66ec-2722-46dd-af5d-047eb8101264&response_type=code&scope=openid%20profile%20email&redirect_uri=https%3A%2F%2Fwww.tasteofhome.com%2F",
  allowedDomains: ["tasteofhome.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#passwordConfirm', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: 'form.registration-form', maxSteps: 2 });
  },
} satisfies SignupAdapter;
