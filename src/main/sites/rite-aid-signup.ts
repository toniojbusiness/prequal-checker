import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Rite Aid closed its stores in 2025; riteaid.com now sells lab tests online under Rite Aid
 * LLC's terms (its reviews come through PrivateMD Labs), with pharmacy "coming soon". Its free
 * patient account is one page: name, email and password, ending in "Sign up" ("Sign up with
 * Google" is a separate button and never clicked). The page carries an invisible reCAPTCHA,
 * which asks nothing of the user unless it raises a challenge.
 */
export default {
  kind: "signup",
  id: "rite-aid-signup",
  name: "Rite Aid",
  startUrl: "https://riteaid.com/signup",
  allowedDomains: ["riteaid.com"],
  // One page, so there is never a button to advance with.
  fill: (ctx) => fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 }),
} satisfies SignupAdapter;
