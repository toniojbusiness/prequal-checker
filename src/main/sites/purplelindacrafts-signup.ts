import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Purplelinda Crafts (yarn, knitting and crochet supplies; a UK store that ships to the USA), on
 * its own site: /create-account asks the full name, the email and a password, with a newsletter
 * box (left unticked); "Create Account" creates the account.
 */
export default {
  kind: "signup",
  id: "purplelindacrafts-signup",
  name: "Purplelinda Crafts",
  startUrl: "https://www.purplelindacrafts.co.uk/create-account",
  allowedDomains: ["purplelindacrafts.co.uk"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = 'form[action*="CUSTOMERUSERREGISTER"]';
    await ctx.cdp.waitFor(`${form} #password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
