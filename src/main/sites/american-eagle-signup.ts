import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * American Eagle and Aerie share one account (and one Real Rewards membership, which is free).
 * The create-account address redirects to the sign-up form on auth.ae.com: email, name, an
 * optional phone, password twice, ZIP, birth month and day, optional AE and Aerie email and
 * text sign-ups, and the Real Rewards terms box. "Create Account" stays greyed out until every
 * required box is filled. A browser already signed in is sent to the account's pages on
 * www.ae.com/us/en/myaccount instead (the Real Rewards account summary).
 */
export default {
  kind: "signup",
  id: "american-eagle-signup",
  name: "American Eagle and Aerie",
  startUrl: "https://www.ae.com/us/en/myaccount/create-account",
  allowedDomains: ["ae.com"],
  // One page, so there is never a button to advance with.
  fill: (ctx) => fillSteps(ctx, {
    next: /(?!)/,
    submit: /^create account$/i,
    signUp: true,
    signedInAt: /^https:\/\/www\.ae\.com\/us\/en\/myaccount\/(?!create-account)/,
    maxSteps: 2,
  }),
} satisfies SignupAdapter;
