import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Goldbelly (regional and restaurant foods shipped nationwide), on its own site: email and one
 * password; "Sign Up" makes the account, signs the browser in and opens the home page. A browser
 * already signed in is sent from the sign-up page to the home page too: an account made before this
 * run.
 */
export default {
  kind: "signup",
  id: "goldbelly-signup",
  name: "Goldbelly",
  startUrl: "https://www.goldbelly.com/sign-up",
  allowedDomains: ["goldbelly.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitUntil(`location.pathname === "/" || !!document.querySelector(${JSON.stringify(`${form} input[type="password"]`)})`, 30_000, "the sign-up form");
    if (await ctx.cdp.evaluate<boolean>('location.pathname === "/"')) {
      ctx.log("Goldbelly already has this browser signed in to an account");
      return "existing-account";
    }
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
