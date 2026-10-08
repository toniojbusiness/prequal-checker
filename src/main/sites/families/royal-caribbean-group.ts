import { clickButton, fillSteps, type FillOutcome } from "../stepFiller";
import type { AdapterContext, SignupAdapter } from "../types";

/**
 * Royal Caribbean Group's brands share one account app (each at its brand's /myaccount, with
 * its own brand's accounts): it opens on the sign-in form, and "Create an account" swaps in the
 * whole sign-up form on one page. Its button reads "Continue" where the site goes on to offer
 * loyalty program enrollment once the account exists, and "Create account" where no enrollment
 * follows: either one creates the account. The form asks for a security question and its
 * answer, which the user chooses.
 */
export async function fillRoyalCaribbeanGroupSignup(ctx: AdapterContext): Promise<FillOutcome> {
  await clickButton(ctx.cdp, /^create an account$/i);
  // One page, so there is never a button to advance with.
  return fillSteps(ctx, { next: /(?!)/, submit: /^(continue|create account)$/i, signUp: true, maxSteps: 2 });
}

export const royalCaribbean: SignupAdapter = {
  kind: "signup",
  id: "royal-caribbean-signup",
  name: "Royal Caribbean",
  startUrl: "https://www.royalcaribbean.com/myaccount/signin",
  allowedDomains: ["royalcaribbean.com"],
  fill: fillRoyalCaribbeanGroupSignup,
};
