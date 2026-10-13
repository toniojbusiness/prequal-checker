import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Steiger Dynamics (custom gaming and living-room PCs), on its own ASP.NET site: a user name (the
 * profile's username), email and the password twice; "Create User" makes the account. The newsletter
 * box below the form is not part of it.
 */
export default {
  kind: "signup",
  id: "steigerdynamics-signup",
  name: "Steiger Dynamics",
  startUrl: "https://www.steigerdynamics.com/account/register",
  allowedDomains: ["steigerdynamics.com"],
  category: "retail-electronics",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[id$="CreateUserStepContainer_ConfirmPassword"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create user$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
