import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** A Gallery for Fine Photography (New Orleans), on WooCommerce with a Gravity Forms register page: a username, the name, email, phone and password twice, with an optional company left empty and both e-mail boxes left unticked; its "Submit" creates the account (not the footer's "Sign Up"). */
export default {
  kind: "signup",
  id: "agallery-signup",
  name: "A Gallery for Fine Photography",
  startUrl: "https://agallery.com/register/",
  allowedDomains: ["agallery.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
