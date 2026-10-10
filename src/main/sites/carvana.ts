import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

// Carvana's auto loan pre-qualification opens as a dialog over its Financing page.
export default {
  id: "carvana",
  name: "Carvana",
  startUrl: "https://www.carvana.com/financing",
  allowedDomains: ["carvana.com"],
  // Seen in a real run: an account the email already has signs in with a code emailed from
  // comms.carvana.com, which Gmail types.
  emailed: { from: ["carvana.com"] },
  testRunSideEffect: "creates a Carvana account with your saved password",
  softPullPhrases: ["no hit to your credit", "no impact to your credit score"],
  async fill(ctx) {
    await clickButton(ctx.cdp, /^get pre-?qualified today$/i);
    await clickButton(ctx.cdp, /^get pre-?qualified$/i);
    return fillSteps(ctx, {
      next: /^next$/i,
      // Anchored: the Financing page behind the dialog has a "Get Pre-Qualified Today" button.
      submit: /^(get|see) (my )?terms$|^submit( (my )?app(lication)?)?$/i,
      // Carvana asks for an account before showing terms: email, then a password.
      account: /^(continue|create (my |an )?account|sign up)$/i,
      maxSteps: 16,
    });
  },
} satisfies PrequalAdapter;
