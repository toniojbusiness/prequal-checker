import { clickLink } from "../adapters/kit/links";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Hockerty (custom-made suits and shirts, its US store), its free account: the sign-in page's
 * "Create an account" tab shows its create form, which asks a full name, the email and a password, with the required privacy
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
    // Its "Create an account" tab shows the form in place of the log-in one.
    if (!(await clickButtonIfShown(ctx.cdp, /^create an account$/i, 20_000))) await clickLink(ctx.cdp, /^create an account$/i);
    await ctx.cdp.waitFor(`${form} #main_pass`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
