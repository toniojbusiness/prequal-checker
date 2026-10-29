import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The IUCN Red List of Threatened Species' free account, on its own Rails site: the sign-up page's
 * register form asks the first and last name, email, the password twice and the required privacy
 * policy box (ticked); "Sign up" ("Register" before October 2026) creates it, sends the browser to
 * the home page and emails a link to confirm the address. The log-in form below it is never
 * filled.
 */
export default {
  kind: "signup",
  id: "iucn-red-list-signup",
  name: "IUCN Red List",
  startUrl: "https://www.iucnredlist.org/users/sign_up",
  allowedDomains: ["iucnredlist.org"],
  category: "education",
  emailed: { from: ["iucnredlist.org"], link: "iucnredlist.org" },
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="user[password_confirmation]"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^(sign up|register)$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
