import { handOffIfBlocked } from "../adapters/guards";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Wayfair signs in and creates accounts from one email-first page ("Enter your email address to
 * sign in or to create an account"); Continue then shows the create-account form for a new
 * email. Its bot protection (HUMAN's "Press & Hold") shows on the home page to a browser it
 * doesn't know yet, and until that is passed the email step only says "An unexpected error
 * occurred". So the run opens the home page first, where the check goes to the user if it
 * shows, then goes on to sign in.
 */
export default {
  kind: "signup",
  id: "wayfair-signup",
  name: "Wayfair",
  startUrl: "https://www.wayfair.com/",
  allowedDomains: ["wayfair.com"],
  async fill(ctx) {
    // The check replaces the page a moment after it loads.
    await ctx.cdp.sleep(3000);
    await handOffIfBlocked(ctx);
    await ctx.cdp.goto("https://www.wayfair.com/v/account/authentication/login");
    return fillSteps(ctx, { next: /^continue$/i, submit: /^create account$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
