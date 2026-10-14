import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Hockerty (custom-made suits and shirts, its US store), its free account: the sign-in page's
 * "Create an account" form asks a full name, the email and a password, with the required privacy
 * and terms boxes, ticked, and a newsletter box left unticked; "Create an account" creates the
 * account.
 */
export default {
  kind: "signup",
  id: "hockerty-signup",
  name: "Hockerty",
  startUrl: "https://www.hockerty.com/en-us/customer/sign_in",
  allowedDomains: ["hockerty.com"],
  category: "retail-apparel",
  async fill(ctx) {
    const form = "form#new_customer_form";
    await ctx.cdp.waitFor(`${form} #main_pass`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
