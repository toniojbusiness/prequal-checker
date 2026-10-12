import { clickLink } from "../adapters/kit/links";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * CheapOair ClubMiles (travel rewards), on its own site: the header's "Sign in / Join" opens a
 * panel that takes the email first (Continue), then a code it emails, which Gmail types, then the
 * account step. A free loyalty account.
 */
export default {
  kind: "signup",
  id: "cheapoair-signup",
  name: "CheapOair ClubMiles",
  startUrl: "https://www.cheapoair.com/",
  allowedDomains: ["cheapoair.com"],
  category: "travel",
  emailed: { from: ["cheapoair.com"] },
  async fill(ctx) {
    // The header's "Sign in / Join" opens the ClubMiles panel.
    if (!(await clickButtonIfShown(ctx.cdp, /sign in ?\/ ?join/i, 15_000))) await clickLink(ctx.cdp, /sign in ?\/ ?join/i);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^(create account|sign up|join|join clubmiles|continue)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
