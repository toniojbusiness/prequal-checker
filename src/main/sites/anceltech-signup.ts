import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** ANCEL (car diagnostic scanners), on its own US store: first and last name, email and the password twice; "Sign Up" makes the account. */
export default {
  kind: "signup",
  id: "anceltech-signup",
  name: "ANCEL",
  startUrl: "https://www.anceltech.com/register.html",
  allowedDomains: ["anceltech.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = "form#subajax";
    await ctx.cdp.waitFor(`${form} input#user-pwd2`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
