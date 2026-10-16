import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The IUCN Red List of Threatened Species' free account, on its own Rails site: the sign-up page's
 * register form asks the first and last name, email, the password twice and the required privacy
 * policy box (ticked); "Register" creates it. The log-in form below it is never filled.
 */
export default {
  kind: "signup",
  id: "iucn-red-list-signup",
  name: "IUCN Red List",
  startUrl: "https://www.iucnredlist.org/users/sign_up",
  allowedDomains: ["iucnredlist.org"],
  category: "education",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="user[password_confirmation]"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
