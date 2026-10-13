import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Great Lakes Potato Chip Co. (kettle chips), on its own store. Its log-in page holds the log-in
 * form and, beside it, the register form: email and the password twice; "Register" makes the
 * account.
 */
export default {
  kind: "signup",
  id: "greatlakespotatochips-signup",
  name: "Great Lakes Potato Chip Co.",
  startUrl: "https://www.greatlakespotatochips.com/accounts/login/",
  allowedDomains: ["greatlakespotatochips.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form#register_form";
    await ctx.cdp.waitFor(`${form} input#id_registration-password2`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
