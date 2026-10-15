import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The Friends of Hackmatack National Wildlife Refuge (the refuge's friends group, Illinois and
 * Wisconsin), on WooCommerce: My Account's Register form asks the email and a password and a
 * username (the profile's); "Register" creates the account. The Log in form beside it is never
 * filled.
 */
export default {
  kind: "signup",
  id: "hackmatacknwr-signup",
  name: "Friends of Hackmatack National Wildlife Refuge",
  startUrl: "https://hackmatacknwr.org/my-account/",
  allowedDomains: ["hackmatacknwr.org"],
  category: "education",
  async fill(ctx) {
    const form = "form.register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
