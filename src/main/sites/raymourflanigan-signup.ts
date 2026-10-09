import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Raymour & Flanigan's header "Account" menu links "Create Account" to its own page, drawn by
 * the site's script once loaded: first and last name, email and a password (at least 10
 * characters with an uppercase and a lowercase letter, a number and a symbol), ending in
 * "Create Account". An email that already has an account is answered on the form, with "Sign In"
 * and "Forgot Password" links. The scan is kept to the form, away from the footer's newsletter
 * email box. The sign-in page (/login) showed Cloudflare's human check on every load while
 * mapping; this page never did, so the run starts here.
 */
export default {
  kind: "signup",
  id: "raymourflanigan-signup",
  name: "Raymour & Flanigan",
  startUrl: "https://www.raymourflanigan.com/account-registration",
  allowedDomains: ["raymourflanigan.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('.AccountRegistration__Form input[name="firstName"]', 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: ".AccountRegistration__Form form", maxSteps: 2 });
  },
} satisfies SignupAdapter;
