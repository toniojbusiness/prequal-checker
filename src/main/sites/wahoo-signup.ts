import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Wahoo Fitness keeps its accounts on its own sign-in service, login.wahoofitness.com (the research
 * list had it with the Magento stores, but its form is its own). The sign-up page is one form:
 * first and last name, email and password, a terms box, which is ticked, and a mailing-list box,
 * unticked where the site ticks it. "Create Wahoo Account" creates the account.
 */
export default {
  kind: "signup",
  id: "wahoo-signup",
  name: "Wahoo Fitness",
  startUrl: "https://login.wahoofitness.com/users/new",
  allowedDomains: ["wahoofitness.com"],
  async fill(ctx) {
    const form = "form#new_user";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create wahoo account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
