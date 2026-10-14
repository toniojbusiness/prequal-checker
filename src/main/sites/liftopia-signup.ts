import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Liftopia (discount ski lift tickets), on its own Rails site. Its sign-up page holds the register
 * form (email, password and confirmation; a modal copy of it is left alone); "Sign Up" makes the
 * account, signs the browser in and sends it to the home page. The sign-up page sends a browser
 * already signed in (an account made before this run) to the home page too, which is an existing
 * account.
 */
export default {
  kind: "signup",
  id: "liftopia-signup",
  name: "Liftopia",
  startUrl: "https://www.liftopia.com/auth/register/sign-up",
  allowedDomains: ["liftopia.com"],
  category: "travel",
  async fill(ctx) {
    const form = "form#new_user";
    const field = `${form} input#user_password_confirmation`;
    await ctx.cdp.waitUntil(`!!document.querySelector(${JSON.stringify(field)}) || !location.pathname.startsWith("/auth/register")`, 30_000, "the sign-up form");
    if (!(await ctx.cdp.evaluate<boolean>(`location.pathname.startsWith("/auth/register")`))) {
      ctx.log("Liftopia sent its sign-up page on to the home page: this browser is signed in to an account");
      return "existing-account";
    }
    await ctx.cdp.waitFor(field, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
