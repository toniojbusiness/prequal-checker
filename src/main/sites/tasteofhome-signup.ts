import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Taste of Home's own sign-in service (auth.tasteofhome.com, FusionAuth): first and last name,
 * email and one password, with a newsletter box (unticked if the site ticks it); "Create Account"
 * makes the account. The Facebook and Google buttons over the form are never clicked.
 */
export default {
  kind: "signup",
  id: "tasteofhome-signup",
  name: "Taste of Home",
  startUrl: "https://auth.tasteofhome.com/oauth2/register?client_id=2dfc66ec-2722-46dd-af5d-047eb8101264&response_type=code&scope=openid%20profile%20email&redirect_uri=https%3A%2F%2Fwww.tasteofhome.com%2F",
  allowedDomains: ["tasteofhome.com"],
  async fill(ctx) {
    const form = "form.registration-form";
    await ctx.cdp.waitFor(`${form} input#password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
