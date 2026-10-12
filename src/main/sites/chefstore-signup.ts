import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * US Foods CHEF'STORE's own site, open to the public: email and password twice, then "Next" to its
 * account details; the last step's button makes the account.
 */
export default {
  kind: "signup",
  id: "chefstore-signup",
  name: "CHEF'STORE",
  startUrl: "https://www.chefstore.com/account/signup/",
  allowedDomains: ["chefstore.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form[action="/account/signup/"] input#confirm', 30_000);
    return fillSteps(ctx, { next: /^next$/i, submit: /^(create (my )?account|sign up|submit|finish|complete( sign ?up)?)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
