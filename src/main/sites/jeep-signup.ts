import { clickLink } from "../adapters/kit/links";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Jeep's owner account, one Stellantis account for its US brands (Jeep, Ram, Dodge, Chrysler), free
 * and with no vehicle needed: the log-in page's "Create Account" link shows a register-email box
 * and "Continue" on the same page (the sign-in form is never filled), then the account step.
 */
export default {
  kind: "signup",
  id: "jeep-signup",
  name: "Jeep (Stellantis owner account)",
  startUrl: "https://www.jeep.com/login.html",
  allowedDomains: ["jeep.com", "stellantis.com", "mopar.com"],
  category: "services",
  async fill(ctx) {
    await clickLink(ctx.cdp, /^create account$/i);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^(create (my )?account|register|submit|sign up)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
