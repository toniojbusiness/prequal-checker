import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Gracious Style (luxury bath linens and home goods), on its own Qwik store. Its create-account
 * page asks for email, the password twice, first and last name, a street address (the second line
 * left empty), city, state, ZIP, country (United States already) and phone, with an interior
 * designer box, a rewards box and a special-offers box (all three left unticked); "Create Account"
 * makes the account. Its boxes sit in no form of their own, so the page's main frame stands in for
 * one, away from the header search and the footer's email sign-up.
 */
export default {
  kind: "signup",
  id: "graciousstyle-signup",
  name: "Gracious Style",
  startUrl: "https://www.graciousstyle.com/create-account/",
  allowedDomains: ["graciousstyle.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = "div.main-frame";
    await ctx.cdp.waitFor(`${form} input#cafconfirmPassword`, 30_000);
    // The password box's own pattern.
    const run = withPasswordRule(ctx, /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z]).{8,}$/, "Gracious Style takes only passwords of 8 or more characters with an upper and a lower case letter and a digit");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
