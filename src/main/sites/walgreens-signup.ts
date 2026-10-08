import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Walgreens' "Create Your Walgreens.com Account" is one page: first and last name, email,
 * password, an optional "Create or link your myWalgreens account" box (left as it is) and a
 * required "I read and agree to the Walgreens Terms of Use". Its button reads "Continue", but
 * it creates the account: the page's script posts the form to /register/signup, the profile
 * service, with an "accountCreate" fraud check. What follows (myWalgreens linking, phone
 * checks) comes once the account exists.
 */
export default {
  kind: "signup",
  id: "walgreens-signup",
  name: "Walgreens",
  startUrl: "https://www.walgreens.com/register/regpersonalinfo.jsp",
  allowedDomains: ["walgreens.com"],
  // One page, so there is never a button to advance with.
  fill: (ctx) => fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 2 }),
} satisfies SignupAdapter;
