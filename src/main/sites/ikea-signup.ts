import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * IKEA's US sign-up address sends a new visitor to its login page on us.accounts.ikea.com, whose
 * Continue sends a one-time sign-in code, so it is never clicked. "I'm buying for my home" opens
 * the free IKEA Family profile form instead (name, birthdate, address, email, an optional
 * preferred store), ending in "Continue to email verification": that sends the form and an
 * email code, so it is the create button. The code goes to the user, or Gmail types it from the
 * email (see SignupAdapter.emailed), and its step's "Verify and continue" sends it (its sign-in
 * service's words, read from its script on 2026-10-18: on 2026-10-17 the code was typed and its
 * step stayed, sent with neither the button beside the box nor Enter). The marketing email box is
 * left as it is.
 */
export default {
  kind: "signup",
  id: "ikea-signup",
  name: "IKEA",
  startUrl: "https://www.ikea.com/us/en/profile/signup/regular/",
  allowedDomains: ["ikea.com"],
  emailed: { from: ["ikea.com"], confirm: /^verify and continue$/i },
  async fill(ctx) {
    await clickButton(ctx.cdp, /^i['’]m buying for my home$/i, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue to email verification$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
