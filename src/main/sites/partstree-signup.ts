import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * PartsTree (outdoor power equipment parts), on its own store: an Account Type list (Personal,
 * left as the site picks it), first and last name, email and one password; "Continue" makes the
 * account. The page's reCAPTCHA is invisible: the click first has it checked, and only then
 * sends the account, so the run waits for the page to leave /register/ before it ends.
 */
export default {
  kind: "signup",
  id: "partstree-signup",
  name: "PartsTree",
  startUrl: "https://www.partstree.com/register/",
  allowedDomains: ["partstree.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = "form:has(input#password)";
    await ctx.cdp.waitFor(`${form} input#last-name`, 30_000);
    // One page: its "Continue" makes the account.
    const outcome = await fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, form, maxSteps: 2 });
    if (outcome === "submitted") await ctx.cdp.waitUntil('!location.pathname.startsWith("/register")', 30_000, "the account page").catch(() => undefined);
    return outcome;
  },
} satisfies SignupAdapter;
