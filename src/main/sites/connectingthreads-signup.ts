import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Connecting Threads (quilting fabric, thread and kits), on its own site: its register page's form
 * takes the first name, email and one password, with a marketing-emails box, unticked if the site
 * ticks it; "Create My Account" makes the account. Its password box reads to the filler as a
 * sign-in form's, so it is named (StepRules.newPassword). The footer's "Sign Up" email box is never
 * filled.
 */
export default {
  kind: "signup",
  id: "connectingthreads-signup",
  name: "Connecting Threads",
  startUrl: "https://www.connectingthreads.com/register",
  allowedDomains: ["connectingthreads.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, form, newPassword: `${form} input[type="password"]`, maxSteps: 2 });
  },
} satisfies SignupAdapter;
