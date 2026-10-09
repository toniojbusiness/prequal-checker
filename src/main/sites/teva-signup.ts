import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { closeDeckersPopups } from "./families/deckers";

/**
 * Teva (Deckers Brands) runs its own Next.js storefront, apart from UGG's and HOKA's. Its login
 * page has "Login" and "Create Account" tabs, and ?tab=1 opens the second: first and last name,
 * email, password and a required phone number, with no texts box it unlocks, and an email list
 * box the site ticks itself, which is unticked. The form's own "Create Account" creates the
 * account; the tab of the same name is outside the form. There is no terms box. Deckers' cookie
 * bar and text-offers pop-up are closed. DataDome checks the browser on some loads and now and
 * then asks for its slider, which goes to the user.
 */
export default {
  kind: "signup",
  id: "teva-signup",
  name: "Teva",
  startUrl: "https://www.teva.com/login?tab=1",
  allowedDomains: ["teva.com"],
  async fill(ctx) {
    const form = 'form:has([data-testid="accSubmit"])';
    await ctx.cdp.waitFor(form, 30_000);
    await closeDeckersPopups(ctx);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form,
      existingAccount: /\ban account with the provided email address already exists\b/i,
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
