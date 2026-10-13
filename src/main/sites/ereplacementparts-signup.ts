import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * eReplacementParts (appliance and tool repair parts), on its own site: email, first and last name,
 * one password and a mailing-list box, unticked if the site ticks it; "Create Account" makes the
 * account.
 */
export default {
  kind: "signup",
  id: "ereplacementparts-signup",
  name: "eReplacementParts",
  startUrl: "https://www.ereplacementparts.com/user/create/",
  allowedDomains: ["ereplacementparts.com"],
  category: "retail-tools",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="Password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
