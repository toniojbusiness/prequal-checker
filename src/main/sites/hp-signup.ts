import { waitForBox } from "../adapters/kit/signupSteps";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * HP's store signs in with an HP account (HP ID): account.id.hp.com sends the browser on to its
 * "Sign in" page on login3.id.hp.com (a username or email box, "Use password", "Send sign-in
 * code"), whose "Create account" button swaps in the create form: first and last name, email, a
 * password, and an "HP may email me with personalized offers, support updates, and event news"
 * box, left as it is. "Create" agrees to the HP Privacy Statement by the click itself; there is
 * no terms box. "Sign in" beside the form goes back and is never clicked. What follows "Create"
 * is unseen here.
 */
export default {
  kind: "signup",
  id: "hp-signup",
  name: "HP",
  startUrl: "https://account.id.hp.com/",
  allowedDomains: ["hp.com"],
  async fill(ctx) {
    await clickButton(ctx.cdp, /^create account$/i, 30_000);
    await waitForBox(ctx, /\bfirst/i, 30_000, "the create-account form");
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
