import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * A free REI online account, not the paid lifetime Co-op membership. "Create an online account"
 * on the sign-in page opens this one-page form (email, name, password twice, an optional
 * "Notify me" emails box), ending in "Create account", whose click agrees to the terms.
 */
export default {
  kind: "signup",
  id: "rei-signup",
  name: "REI",
  startUrl: "https://www.rei.com/yaRegistration?toUrl=/YourAccountInfoInView",
  allowedDomains: ["rei.com"],
  // One page, so there is never a button to advance with.
  fill: (ctx) => fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 }),
} satisfies SignupAdapter;
