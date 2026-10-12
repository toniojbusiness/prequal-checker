import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * seats.aero (award flight search), on its own site: its sign-in and sign-up are one email box
 * (Continue); a new email gets the free account, confirmed by a code it emails, which Gmail types.
 * Pro is an optional paid plan, never started.
 */
export default {
  kind: "signup",
  id: "seats-aero-signup",
  name: "seats.aero",
  startUrl: "https://seats.aero/",
  allowedDomains: ["seats.aero"],
  category: "travel",
  emailed: { from: ["seats.aero"] },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
