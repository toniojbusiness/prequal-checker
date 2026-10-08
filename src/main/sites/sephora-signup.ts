import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

// A Sephora account is a Beauty Insider membership, which is free. "Create Account" on the
// Beauty Insider page opens a dialog asking for the email first; Continue then shows the
// rest of the form (name, password, phone, birthday month and day, ZIP), ending in "Join
// Now". Joining agrees to the terms by the click itself: there is no terms checkbox. The
// marketing text alerts box is left as it is.
export default {
  kind: "signup",
  id: "sephora-signup",
  name: "Sephora",
  startUrl: "https://www.sephora.com/BeautyInsider",
  allowedDomains: ["sephora.com"],
  async fill(ctx) {
    await clickButton(ctx.cdp, /^create account$/i);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^join now$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
