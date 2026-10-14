import { clickLink } from "../adapters/kit/links";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Cleanwaste (portable toilets and waste bags), on WooCommerce: its account panel's "Create an Account" switches to the register form (name, email and a password, with a newsletter box left unticked); "Register" creates the account. */
export default {
  kind: "signup",
  id: "cleanwaste-signup",
  name: "Cleanwaste",
  startUrl: "https://cleanwaste.com/my-account/",
  allowedDomains: ["cleanwaste.com"],
  category: "retail-sports",
  async fill(ctx) {
    if (!(await clickButtonIfShown(ctx.cdp, /^create an account$/i, 5000))) await clickLink(ctx.cdp, /^create an account$/i).catch(() => undefined);
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
